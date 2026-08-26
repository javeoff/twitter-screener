# Архитектура

## 1. Стек (предложение)

- **TypeScript monorepo** (pnpm workspaces)
- `apps/web` — Next.js: галерея, настройки проектов, дашборд
- `apps/worker` — воркер: расписание, прогоны акторов, скоринг, алерты
- `apps/mcp` — MCP-сервер (streamable HTTP)
- `packages/core` — домен, схема БД, скоринг
- `packages/sources` — адаптеры Apify / X API / импорт
- `packages/actions` — отправка касаний
- `packages/alerts` — Discord / email / webhook / Telegram
- **Postgres + Drizzle**, очередь **pg-boss** (без отдельного Redis на старте)
- LLM — через Anthropic SDK, модель по умолчанию `claude-sonnet-5`, для батч-скоринга
  дешёвых кандидатов — `claude-haiku-4-5`

Причина выбора: один язык на всё, MCP-сервер и веб делят домен, деплой web на Vercel +
воркер отдельным long-running процессом.

## 2. Модель данных

```
project ──┬── source ──── source_run ──── raw_item
          │                                  │
          │                              tweet ──── account
          │                                  │         │
          ├── signal ◄──────────────────────┘         │
          │     │                                      │
          │     ├── draft (варианты ответа)            │
          │     └── touch ──── outcome                 │
          │                                            │
          ├── sender ──────────────────────────────────┘
          ├── suppression
          ├── alert_rule ──── alert_channel
          └── budget_usage
```

### Ключевые таблицы

**`project`** — `id, name, product_brief, icp, scoring_config(jsonb), reply_style(jsonb),
budget_usd_per_day, status`. Всё специфичное для продукта — здесь.

**`source`** — `id, project_id, kind, config(jsonb), schedule, cursor, priority,
last_run_at, health, hit_rate`.
`kind ∈ {search_query, watchlist, competitor_replies, engagers, list, follower_graph, mentions}`.
`hit_rate` — доля апрувнутых сигналов, драйвит адаптивную частоту.

**`tweet`** — `id (X id, PK), author_id, text, created_at, lang, metrics(jsonb),
conversation_id, in_reply_to, urls, media, raw(jsonb), first_seen_at`.
Общая на весь инстанс: один твит может быть релевантен нескольким проектам, платить
за него дважды не нужно.

**`account`** — `id (X id, PK), handle, name, bio, website, followers, following, verified,
created_at, lang, enrichment(jsonb), icp_fit_by_project(jsonb), enriched_at`.
`enrichment` держит результат разбора сайта (есть ли доки, на чём собраны, найденный email).

**`signal`** — `id, project_id, tweet_id, trigger_type, score, score_breakdown(jsonb),
reasoning, status, expires_at, created_at`.
`status ∈ {new, approved, rejected, snoozed, acted, expired}`.
Уникальность `(project_id, tweet_id)`.

**`draft`** — `id, signal_id, stance, text, model, created_at, chosen`.
`stance ∈ {helpful, helpful_product, reframe, question}`.

**`touch`** — `id, project_id, account_id, signal_id?, sender_id, kind, payload,
status, external_id, scheduled_at, sent_at`.
`kind ∈ {like, follow, reply, quote, dm, email}`.

**`outcome`** — `id, touch_id, kind, detected_at, meta`.
`kind ∈ {replied, followed_back, dm_opened, clicked, converted, blocked}`.

**`suppression`** — `project_id?, account_id, reason, until`.
`reason ∈ {do_not_contact, recently_touched, competitor, customer, low_quality, manual}`.
Глобальные записи (без `project_id`) действуют на все проекты.

**`sender`** — `id, project_id, handle, auth_ref, daily_limits(jsonb), used_today(jsonb),
warmup_stage`.

**`source_run`** — `id, source_id, actor_id, input_hash, run_id, items, new_items,
cost_usd, status, started_at, finished_at`. Аудит + основа для бюджета и health-check.

## 3. Конвейер обработки

```
1. schedule      pg-boss ставит задачу по source.schedule с учётом priority/hit_rate
2. fetch         SourceProvider → actor run → raw_item (сырьё сохраняем как есть)
3. normalize     raw_item → tweet + account (upsert)
4. dedupe        уже виденные tweet_id отбрасываются до всякого LLM
5. prefilter     дешёвые правила: язык, min followers, возраст аккаунта, стоп-слова,
                 suppression, «это реклама», «это ретвит» → отсев ~70% без затрат на LLM
6. enrich        account, если enriched_at устарел: профиль, сайт, стек, DM-статус
7. score         icp_fit (кэш на аккаунт) × intent (LLM) × reply_window × reach
8. gate          score < threshold → drop; ≥ threshold → signal(new)
9. draft         генерация 2–4 вариантов ответа с контекстом треда и уже существующих реплаев
10. alert        alert_rule → Discord / email / webhook
11. human        approve / reject / snooze в галерее (или через кнопки в Discord)
12. act          ActionProvider → touch, соблюдая лимиты отправителя и cooldown'ы
13. observe      через 24/72 ч — проверка треда, подписок, кликов → outcome
14. learn        решения оператора и outcome идут в few-shot и в подстройку весов
```

Шаг 5 критичен для стоимости: LLM не должен видеть 70% входящего потока.

## 4. Скоринг

```ts
score = w.icp * icp_fit
      * w.intent * intent
      * w.window * reply_window
      * w.reach  * reach
```

- `icp_fit` — LLM по био/сайту/стеку, кэш на аккаунт (TTL 30 дней), пересчёт при смене био.
- `intent` — LLM по тексту поста + брифу проекта; на вход подаётся тип триггера как подсказка.
- `reply_window` — детерминированная функция: `exp(-age/τ)` где τ зависит от типа триггера
  (2 ч для A1, 2 недели для B3), умножается на штраф за число уже существующих ответов.
- `reach` — логарифм от подписчиков автора, нормированный, плюс текущая скорость engagement.

Веса `w` живут в `project.scoring_config` и настраиваются в UI.
`score_breakdown` всегда сохраняется — оператор видит разбор, а не «магическое число».

## 5. Guardrails

Жёсткие, не отключаемые без явного флага:

- `max_touches_per_sender_per_day`, отдельно по типам (reply / dm / follow).
- Cooldown на аккаунт: не более одного касания в N дней (по умолчанию 30).
- Один reply на `conversation_id` — никогда не влезать в тред дважды.
- Suppression проверяется дважды: на шаге 5 и повторно непосредственно перед отправкой.
- Дефолт — ручное подтверждение. Авто-режим включается на уровне проекта и только для
  `like`/`follow`, для reply/DM — по явному флагу и с порогом score.
- Jitter по времени: касания не уходят пачкой ровно в :00.
- Warm-up для новых отправителей: лимиты растут по расписанию.

## 6. Алерты

`alert_rule`: `project_id, name, condition(jsonb), channel_id, throttle, digest`.
Условие — фильтр по `trigger_type`, `score >`, `author.followers >`, ключевым словам.

Каналы:

- **Discord** — вебхук для дайджестов; бот с interaction-кнопками (`Approve` / `Reject` /
  `Draft`) для мгновенных алертов по горячим сигналам. Апрув прямо из Discord — самая
  ценная фича для скорости реакции: окно A1 — два часа, и заходить ради этого в веб-UI никто
  не будет.
- **Email (Resend)** — ежедневный/еженедельный дайджест: топ-N сигналов, что отправлено,
  что ответили, расход бюджета.
- **Webhook** — произвольный HTTPS с HMAC-подписью, для интеграции с чем угодно.
- **Telegram** — по тому же интерфейсу, если понадобится.

Throttle обязателен: «горячий» алерт не чаще чем раз в X минут, остальное — в дайджест.

## 7. Внешние интерфейсы

### 7.1. REST API

```
GET    /api/v1/projects
POST   /api/v1/projects/:id/sources
GET    /api/v1/signals?project=&status=&min_score=&trigger=
POST   /api/v1/signals/:id/approve      { draft_id | text }
POST   /api/v1/signals/:id/reject       { reason }
GET    /api/v1/accounts/:handle          # карточка + вся история касаний
POST   /api/v1/accounts/:handle/suppress
POST   /api/v1/touches                   # ручное логирование касания
GET    /api/v1/analytics/funnel
POST   /api/v1/webhooks                  # подписка на события
```

События вебхуков: `signal.created`, `signal.hot`, `touch.sent`, `outcome.replied`,
`outcome.converted`, `budget.exceeded`, `source.unhealthy`.

### 7.2. MCP-сервер

Чтобы аутрич можно было вести из Claude/агента, а не только из UI:

| Tool | Что делает |
|---|---|
| `list_projects` | проекты и их конфиг |
| `search_signals` | сигналы по фильтрам (проект, статус, score, тип триггера) |
| `get_signal` | сигнал + тред + профиль автора + история касаний |
| `draft_reply` | сгенерировать варианты ответа под заданной позицией |
| `approve_signal` / `reject_signal` | решение по карточке |
| `log_touch` | зафиксировать касание, сделанное вручную |
| `get_account` | карточка аккаунта со всем обогащением |
| `suppress_account` | в do-not-contact |
| `add_source` | добавить запрос/watchlist на лету |
| `run_source_now` | принудительный прогон |
| `get_pipeline_stats` | воронка, конверсии, расход бюджета |

Это же покрывает пункт «наличие MCP/API для интеграции»: MCP — для агентов, REST+webhooks —
для сервисов.

### 7.3. Интеграции наружу

- **Notion / Airtable** — синк сигналов и контактов, если команда живёт там.
- **Resend** — кросс-канал: когда DM закрыты, а email найден.
- **Аналитика продукта** — вебхук о достижении цели возвращается в CRM и закрывает петлю
  атрибуции. Для Docsbook это его собственные goals/funnels + UTM.

## 8. Мультипроектность

- Данные твитов и аккаунтов — общие на инстанс (экономия на скрапинге).
- Сигналы, скоринг, касания, suppression, бюджеты — на проект.
- Проект переключается в UI; API/MCP принимают `project_id` явно.
- Один аккаунт X может быть лидом в проекте A и клиентом (suppression) в проекте B.

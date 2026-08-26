import { sql } from './index';
import { seed } from './seedData';

const result = await seed();
if (result.skipped) {
  console.log('В базе уже есть источники — сид пропущен.');
} else {
  console.log('Создано:', result.created.join(', '));
}
await sql.end();

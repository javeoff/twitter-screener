export type AlertItem = {
  signalId: number;
  sourceName: string;
  score: number;
  handle: string;
  followers: number;
  postUrl: string;
  text: string;
  reason: string | null;
  postedAt: Date;
};

export type AlertPayload = {
  ruleName: string;
  items: AlertItem[];
  appUrl: string;
};

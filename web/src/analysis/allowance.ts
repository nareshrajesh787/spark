/** Analyses an account may run in 24 hours. Safe to import from client code. */
export const DAILY_ANALYSES = 10;

/**
 * Minutes of audio an account may have analysed in a calendar month (UTC), as
 * measured by the server.
 */
export const MONTHLY_AUDIO_MINUTES = 30;

/** Chat replies an account may have in 24 hours. */
export const DAILY_CHAT_REPLIES = 30;
/** Question predictions an account may ask for in 24 hours. */
export const DAILY_QUESTION_PREDICTIONS = 5;
/** The longest question to the coach, in characters. */
export const CHAT_MESSAGE_MAX = 500;

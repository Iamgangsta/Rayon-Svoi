export class GameError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const bad = (code: string, message: string) => new GameError(400, code, message);

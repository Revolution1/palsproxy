export class RenderError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = "RenderError";
    this.code = code;
  }
}

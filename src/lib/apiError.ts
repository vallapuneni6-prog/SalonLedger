export class ApiError extends Error {
  status: number;
  fields?: Record<string, string[] | undefined>;
  constructor(message: string, status: number, fields?: Record<string, string[] | undefined>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

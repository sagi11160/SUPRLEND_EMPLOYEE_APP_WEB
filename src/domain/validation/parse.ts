import { ZodError, type ZodTypeAny } from "zod";

export function zodErrorToMessage(error: ZodError): string {
  const lines = error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "root";
    return `${path}: ${issue.message}`;
  });
  return lines.join("\n");
}

export function parseWithSchema<TSchema extends ZodTypeAny>(
  schema: TSchema,
  input: unknown
): ReturnType<TSchema["parse"]> {
  try {
    return schema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new Error(zodErrorToMessage(error));
    }
    throw error;
  }
}

import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { loadApiDocument } from '../../src/routes/docs.routes.js';

type Json = Record<string, unknown>;
interface Media {
  schema: Json;
  example?: unknown;
}
export interface Operation {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  /** public, cookie, signature, any, or the roles that may use it. */
  access: string;
  query: { name: string; required?: boolean }[];
  /** The example of the document. */
  body: Json | undefined;
  replies: Record<string, Media | undefined>;
}

const document = loadApiDocument() as { paths: Record<string, Record<string, Json>>; components: Json };

/** Every endpoint of the API document. The security tests run over this list, so a new endpoint is tested as soon as it is described. */
export const operations: Operation[] = Object.entries(document.paths).flatMap(([path, methods]) =>
  Object.entries(methods).flatMap(([method, raw]) => {
    const operation = raw as {
      'x-role'?: string;
      parameters?: { name: string; in: string; required?: boolean }[];
      requestBody?: { content: Record<string, Media> };
      responses?: Record<string, { content?: Record<string, Media> }>;
    };
    if (!operation.responses) return [];
    return {
      method: method as Operation['method'],
      path,
      access: operation['x-role'] ?? 'public',
      query: (operation.parameters ?? []).filter((parameter) => parameter.in === 'query'),
      body: operation.requestBody?.content['application/json']?.example as Json | undefined,
      replies: Object.fromEntries(Object.entries(operation.responses).map(([status, reply]) => [status, reply.content?.['application/json']])),
    };
  }),
);

/** Schemas joined with allOf are put together, because each part alone would refuse the fields of the others. */
function joined(parts: Json[]): Json {
  const objects = parts.map((part) => {
    if (part.allOf) return joined(part.allOf as Json[]);
    return typeof part.$ref === 'string' ? inline((document.components.schemas as Record<string, Json>)[part.$ref.split('/').at(-1)!]!) : part;
  });
  return {
    type: 'object',
    properties: Object.assign({}, ...objects.map((each) => each.properties)),
    required: objects.flatMap((each) => (each.required as string[] | undefined) ?? []),
  };
}
const inline = (schema: Json): Json => (schema.allOf ? joined(schema.allOf as Json[]) : schema);

/** An object may hold only what the document names, so a private field that slips into a reply is found. */
function closed(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(closed);
  if (!schema || typeof schema !== 'object') return schema;
  const copy = Object.fromEntries(Object.entries(inline(schema as Json)).map(([key, value]) => [key, key === 'example' || key === 'examples' ? value : closed(value)]));
  if (copy.properties && copy.additionalProperties === undefined) copy.additionalProperties = false;
  return copy;
}

const ajv = new Ajv2020({ strict: false, allErrors: true });
(addFormats as unknown as (ajv: Ajv2020) => void)(ajv);
ajv.addSchema({ $id: 'api', components: closed(document.components) });

/** Compares a reply with the document. Returns what is wrong, or nothing. */
export function problemsOf({ replies }: Operation, status: number, body: unknown): string | undefined {
  const reply = replies[String(status)];
  if (!reply) return `the status ${status} is not described`;
  const schema = JSON.parse(JSON.stringify(closed(reply.schema)).replaceAll('"#/components', '"api#/components')) as Json;
  return ajv.validate(schema, body) ? undefined : (ajv.errors ?? []).map(({ instancePath, message, params }) => `${instancePath} ${message} ${JSON.stringify(params)}`).join('; ');
}

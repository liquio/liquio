import JSON5 from 'json5';
import { useEffect, useRef, useState } from 'react';

export interface EditorSchema {
  properties?: Record<string, EditorSchema>;
  [key: string]: unknown;
}

const parseSchema = (value: string): EditorSchema | null => {
  try {
    return (JSON5.parse(value) as EditorSchema) || {};
  } catch (error) {
    console.error('Invalid JSON schema:', error);
    return null;
  }
};

const serialize = (schema: EditorSchema) => JSON.stringify(schema, null, 2);

export const useSchema = (value: string, onChange?: (value: string) => void) => {
  const [initial] = useState(() => {
    const parsed = parseSchema(value) ?? {};
    return { schema: parsed, page: Object.keys(parsed.properties || {})[0] ?? null };
  });
  const [currentPage, setCurrentPage] = useState<string | null>(initial.page);
  const [schema, setSchema] = useState<EditorSchema>(initial.schema);
  // Serialized schema that the parent value and the local schema agree on: after either side changes
  // it equals both, so neither the push nor the pull effect fires again.
  const syncedRef = useRef<string>(serialize(initial.schema));
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    const next = serialize(schema);
    if (next === syncedRef.current) return;
    syncedRef.current = next;
    onChangeRef.current?.(next);
  }, [schema]);

  useEffect(() => {
    if (!value || value === syncedRef.current) return;
    const parsed = parseSchema(value);
    if (!parsed) return;
    syncedRef.current = serialize(parsed);
    setSchema(parsed);
  }, [value]);

  useEffect(() => {
    if (currentPage) return;
    const firstPage = Object.keys(schema.properties || {})[0];
    if (firstPage) setCurrentPage(firstPage);
  }, [schema, currentPage]);

  const handleChangePageSchema = (newSchema: EditorSchema) => {
    if (!currentPage) return;
    setSchema((previousSchema) => ({
      ...previousSchema,
      properties: { ...previousSchema.properties, [currentPage]: newSchema },
    }));
  };

  const currentPageSchema = currentPage ? schema.properties?.[currentPage] || {} : {};
  return { schema, handleChange: setSchema, currentPage, setCurrentPage, currentPageSchema, handleChangePageSchema };
};

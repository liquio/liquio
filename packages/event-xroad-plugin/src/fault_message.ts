const PropByPath = require("prop-by-path");

const CODE_PATHS = [
  "PetitionExchangeExpAnswer.0.FaultCode.0",
  "s:Fault.0.faultcode.0",
  "s:Fault.0.s:Code.0.s:Value.0",
];
const DESCRIPTION_PATHS = [
  "s:Fault.0.faultstring.0",
  "s:Fault.0.s:Reason.0.s:Text.0",
];

// The other system sets no limit on either value.
const MAX_CODE_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 200;

/**
 * Error text for a fault that carries only the reported code and description,
 * never the rest of the answer, which may hold personal data.
 */
export const faultMessage = (parsedResponse: unknown): string => {
  const code = findText(parsedResponse, CODE_PATHS, MAX_CODE_LENGTH);
  const description = findText(
    parsedResponse,
    DESCRIPTION_PATHS,
    MAX_DESCRIPTION_LENGTH,
  );

  return [
    "X-Road returned an error",
    code && ` (code: ${code})`,
    description && `: ${description}`,
  ].join("");
};

const findText = (
  parsedResponse: unknown,
  paths: string[],
  maxLength: number,
): string => {
  for (const path of paths) {
    const node: unknown = PropByPath.get(
      parsedResponse,
      `s:Envelope.s:Body.0.${path}`,
    );
    // xml2js gives a string, or `{ _: text, $: attributes }` for an element with attributes.
    const value = typeof node === "string" ? node : (node as { _?: string })?._;
    const text = value?.replace(/\s+/g, " ").trim();

    if (text) {
      return text.length > maxLength
        ? `${text.substring(0, maxLength)}...`
        : text;
    }
  }

  return "";
};

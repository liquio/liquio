import axios from "axios";
import { PluginContext } from "@liquio/plugin-sdk";

import { XroadProvider } from "./xroad_provider";
import { XroadOptions } from "./types";

jest.mock("axios");
const mockedAxios = axios as jest.MockedFunction<typeof axios>;

describe("XroadProvider", () => {
  let logSave: jest.Mock;
  let context: PluginContext;

  const baseOptions: XroadOptions = {
    trembitaUrl: "https://trembita.example.com/soap",
    timeout: 20000,
    debug: false,
    trembitaHeader: {
      service: {
        soapAction: "http://x-road.eu/xsd/xroad.xsd#PostPetition",
        serviceCode: "PostPetition",
      },
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    logSave = jest.fn().mockResolvedValue("log-id");
    context = {
      log: { save: logSave } as unknown as PluginContext["log"],
      pluginConfig: {},
    };
  });

  const buildData = () => ({
    transformedData: {
      workflowId: "wf-1",
      documentId: "doc-1",
      soapMessage: "<soap:Envelope>request</soap:Envelope>",
      soapMessageForLog: "<soap:Envelope>request-for-log</soap:Envelope>",
      sendFileFromEventKeyName: "file-key",
      fileIdFromEvent: "file-1",
    },
    service: "PostPetition",
  });

  it("sends a SOAP request and returns { request, response, isDone: true } on success", async () => {
    const responseXml =
      "<SOAP-ENV:Envelope><SOAP-ENV:Body><PetitionExchangeAnswer><done>true</done></PetitionExchangeAnswer></SOAP-ENV:Body></SOAP-ENV:Envelope>";
    mockedAxios.mockResolvedValueOnce({ data: responseXml });

    const provider = new XroadProvider(context, {
      ...baseOptions,
      debug: true,
    });
    const result = await provider.send(buildData());

    expect(mockedAxios).toHaveBeenCalledWith(
      expect.objectContaining({
        url: baseOptions.trembitaUrl,
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "text/xml",
          SOAPAction: baseOptions.trembitaHeader.service.soapAction,
        }),
        data: buildData().transformedData.soapMessage,
        timeout: baseOptions.timeout,
      }),
    );
    expect(result.response).toBe(responseXml);
    expect(result.isDone).toBe(true);
    expect(result.request).toBeDefined();
  });

  it("logs scrubbed explicit request options without spreading them", async () => {
    mockedAxios.mockResolvedValueOnce({
      data: "<SOAP-ENV:Envelope><SOAP-ENV:Body><PetitionExchangeAnswer><done>true</done></PetitionExchangeAnswer></SOAP-ENV:Body></SOAP-ENV:Envelope>",
    });

    const provider = new XroadProvider(context, {
      ...baseOptions,
      trembitaUrl: "https://user:pass@trembita.example.com/soap?token=secret",
    });
    await provider.send(buildData());

    const call = logSave.mock.calls.find(
      ([name]) => name === "send-to-trembita|request-options",
    );
    const logged = call[1].requestOptions;
    expect(Object.keys(logged).sort()).toEqual(
      [
        "data",
        "method",
        "requestBodySizeInMB",
        "soapAction",
        "timeout",
        "url",
      ].sort(),
    );
    expect(logged.url).toBe("https://trembita.example.com/soap");
    expect(JSON.stringify(call[1])).not.toContain("secret");
    expect(JSON.stringify(call[1])).not.toContain("pass");
  });

  it("omits the request from the result when debug is false", async () => {
    const responseXml =
      "<SOAP-ENV:Envelope><SOAP-ENV:Body><PetitionExchangeAnswer><done>true</done></PetitionExchangeAnswer></SOAP-ENV:Body></SOAP-ENV:Envelope>";
    mockedAxios.mockResolvedValueOnce({ data: responseXml });

    const provider = new XroadProvider(context, baseOptions);
    const result = await provider.send(buildData());

    expect(result.request).toBeUndefined();
  });

  it("throws when the response is a SOAP fault for a PostPetition service", async () => {
    const responseXml =
      "<SOAP-ENV:Envelope><SOAP-ENV:Body><SOAP-ENV:Fault><faultstring>boom</faultstring></SOAP-ENV:Fault></SOAP-ENV:Body></SOAP-ENV:Envelope>";
    mockedAxios.mockResolvedValueOnce({ data: responseXml });

    const provider = new XroadProvider(context, baseOptions);

    await expect(provider.send(buildData())).rejects.toThrow();
  });

  it("throws when a PostPetition8-style response has a non-zero FaultCode", async () => {
    const responseXml =
      "<SOAP-ENV:Envelope><SOAP-ENV:Body><PetitionExchangeExpAnswer><FaultCode>1</FaultCode></PetitionExchangeExpAnswer></SOAP-ENV:Body></SOAP-ENV:Envelope>";
    mockedAxios.mockResolvedValueOnce({ data: responseXml });

    const options: XroadOptions = {
      ...baseOptions,
      trembitaHeader: {
        service: {
          soapAction: "http://x-road.eu/xsd/xroad.xsd#PostPetition8",
          serviceCode: "PostPetition8",
        },
      },
    };
    const provider = new XroadProvider(context, options);

    await expect(provider.send(buildData())).rejects.toThrow();
  });

  it("does not fault when a PostPetition8-style response has a zero FaultCode", async () => {
    const responseXml =
      "<SOAP-ENV:Envelope><SOAP-ENV:Body><PetitionExchangeExpAnswer><FaultCode>0</FaultCode></PetitionExchangeExpAnswer></SOAP-ENV:Body></SOAP-ENV:Envelope>";
    mockedAxios.mockResolvedValueOnce({ data: responseXml });

    const options: XroadOptions = {
      ...baseOptions,
      trembitaHeader: {
        service: {
          soapAction: "http://x-road.eu/xsd/xroad.xsd#PostPetition8",
          serviceCode: "PostPetition8",
        },
      },
    };
    const provider = new XroadProvider(context, options);

    const result = await provider.send(buildData());

    expect(result.isDone).toBe(false);
  });

  it("reports isDone: true for a listMethods response", async () => {
    const responseXml =
      "<SOAP-ENV:Envelope><SOAP-ENV:Body><xro:listMethodsResponse>x</xro:listMethodsResponse></SOAP-ENV:Body></SOAP-ENV:Envelope>";
    mockedAxios.mockResolvedValueOnce({ data: responseXml });

    const provider = new XroadProvider(context, baseOptions);
    const result = await provider.send(buildData());

    expect(result.isDone).toBe(true);
  });

  it("uses serviceList[service] over trembitaHeader.service when present", async () => {
    const responseXml =
      "<SOAP-ENV:Envelope><SOAP-ENV:Body><PetitionExchangeAnswer><done>true</done></PetitionExchangeAnswer></SOAP-ENV:Body></SOAP-ENV:Envelope>";
    mockedAxios.mockResolvedValueOnce({ data: responseXml });

    const options: XroadOptions = {
      ...baseOptions,
      serviceList: {
        PostPetition: {
          soapAction: "http://x-road.eu/xsd/xroad.xsd#OverriddenAction",
          serviceCode: "PostPetition",
        },
      },
    };
    const provider = new XroadProvider(context, options);
    await provider.send(buildData());

    expect(mockedAxios).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({
          SOAPAction: "http://x-road.eu/xsd/xroad.xsd#OverriddenAction",
        }),
      }),
    );
  });

  const REQUEST_MARKERS = ["MARK-SOAP", "MARK-FOR-LOG"];
  const ANSWER_MARKER = "MARK-ANSWER";
  const markedData = () => {
    const data = buildData();
    data.transformedData.soapMessage = `<soap:Envelope>${REQUEST_MARKERS[0]}</soap:Envelope>`;
    data.transformedData.soapMessageForLog = `<soap:Envelope>${REQUEST_MARKERS[1]}</soap:Envelope>`;
    return data;
  };

  const envelope = (body: string, prefix = "SOAP-ENV") =>
    `<${prefix}:Envelope><${prefix}:Body>${body}</${prefix}:Body></${prefix}:Envelope>`;
  const fault = (content: string) =>
    envelope(`<SOAP-ENV:Fault>${content}</SOAP-ENV:Fault>`);
  const doneAnswer = envelope(
    `<PetitionExchangeAnswer><done>true</done><data>${ANSWER_MARKER}</data></PetitionExchangeAnswer>`,
  );

  const createProvider = (
    serviceCode = "PostPetition",
    options: Partial<XroadOptions> = {},
  ) =>
    new XroadProvider(context, {
      ...baseOptions,
      trembitaHeader: {
        service: { soapAction: "action", serviceCode },
      },
      ...options,
    });

  const sendError = async (provider: XroadProvider) => {
    const error = await provider.send(markedData()).then(
      () => undefined,
      (e) => e,
    );
    expect(error).toBeInstanceOf(Error);
    return error as Error & {
      details?: { requestOptions: Record<string, unknown> };
    };
  };

  const loggedText = () => JSON.stringify(logSave.mock.calls);
  const logEntry = (name: string) =>
    logSave.mock.calls.find(([entry]) => entry === name)?.[1];
  const expectNoMarkers = (value: string) => {
    for (const marker of [...REQUEST_MARKERS, ANSWER_MARKER]) {
      expect(value).not.toContain(marker);
    }
  };

  describe("with debug off", () => {
    it("masks the content of a successful send in the log", async () => {
      mockedAxios.mockResolvedValueOnce({ data: doneAnswer });

      const result = await createProvider().send(markedData());

      expect(result.response).toBe(doneAnswer);
      expectNoMarkers(loggedText());
      const requestEntry = logEntry("send-to-trembita|request-options");
      expect(Object.keys(requestEntry).sort()).toEqual([
        "documentId",
        "fileIdFromEvent",
        "requestOptions",
        "sendFileFromEventKeyName",
        "workflowId",
      ]);
      expect(requestEntry.requestOptions.data).toBe("***");
      expect(logEntry("send-to-trembita|response")).toEqual({
        response: "***",
      });
      expect(logEntry("send-to-trembita|parsed-response")).toEqual({
        response: "***",
        isFault: false,
      });
    });

    it("reports the code and description of a SOAP 1.1 fault only", async () => {
      mockedAxios.mockResolvedValueOnce({
        data: fault(
          `<faultcode>Server.Error</faultcode><faultstring>boom</faultstring><detail>${ANSWER_MARKER}</detail>`,
        ),
      });

      const error = await sendError(createProvider());

      expect(error.message).toBe(
        "X-Road returned an error (code: Server.Error): boom",
      );
      expectNoMarkers(error.message);
      expectNoMarkers(JSON.stringify(error.details));
      expectNoMarkers(loggedText());
      expect(logEntry("send-to-trembita|parsed-response")).toEqual({
        response: "***",
        isFault: true,
      });
      expect(logEntry("send-to-trembita|parsed-response|error")).toEqual({
        response: "***",
        isDone: false,
      });
    });

    it("takes the text of a fault string that has attributes", async () => {
      mockedAxios.mockResolvedValueOnce({
        data: fault(
          `<faultcode>Server</faultcode><faultstring xml:lang="en">boom</faultstring>`,
        ),
      });

      const error = await sendError(createProvider());

      expect(error.message).toBe(
        "X-Road returned an error (code: Server): boom",
      );
    });

    it("reads the code and description of a SOAP 1.2 fault", async () => {
      mockedAxios.mockResolvedValueOnce({
        data: envelope(
          `<soapenv:Fault><soapenv:Code><soapenv:Value>soapenv:Receiver</soapenv:Value></soapenv:Code><soapenv:Reason><soapenv:Text xml:lang="en">boom</soapenv:Text></soapenv:Reason></soapenv:Fault>`,
          "soapenv",
        ),
      });

      const error = await sendError(createProvider());

      // The parser rewrites the `soapenv` prefix throughout the answer.
      expect(error.message).toBe(
        "X-Road returned an error (code: s:Receiver): boom",
      );
    });

    it.each([
      [
        "only a description",
        "<faultstring>boom</faultstring>",
        "X-Road returned an error: boom",
      ],
      [
        "only a code",
        "<faultcode>Server</faultcode>",
        "X-Road returned an error (code: Server)",
      ],
      [
        "empty elements",
        `<faultcode/><faultstring xml:lang="en"> </faultstring>`,
        "X-Road returned an error",
      ],
    ])(
      "builds the message for a fault with %s",
      async (_, content, message) => {
        mockedAxios.mockResolvedValueOnce({ data: fault(content) });

        const error = await sendError(createProvider());

        expect(error.message).toBe(message);
      },
    );

    it("reports a non-zero FaultCode", async () => {
      mockedAxios.mockResolvedValueOnce({
        data: envelope(
          "<PetitionExchangeExpAnswer><FaultCode>1</FaultCode></PetitionExchangeExpAnswer>",
        ),
      });

      const error = await sendError(createProvider("PostPetition8"));

      expect(error.message).toBe("X-Road returned an error (code: 1)");
    });

    it("reports a SOAP fault answered to a PostPetition8 service", async () => {
      mockedAxios.mockResolvedValueOnce({
        data: fault(
          "<faultcode>Server</faultcode><faultstring>boom</faultstring>",
        ),
      });

      const error = await sendError(createProvider("PostPetition8"));

      expect(error.message).toBe(
        "X-Road returned an error (code: Server): boom",
      );
    });

    it.each([
      ["HTML", `<html><body><p>${ANSWER_MARKER}<br></body></html>`],
      ["broken XML", `<SOAP-ENV:Envelope><a>${ANSWER_MARKER}</b>`],
      [
        "a broken envelope",
        `<SOAP-ENV:Envelope><a>${ANSWER_MARKER}</SOAP-ENV:Envelope>`,
      ],
    ])("reports a bare error for %s", async (_, answer) => {
      mockedAxios.mockResolvedValueOnce({ data: answer });

      const error = await sendError(createProvider("PostPetition8"));

      expect(error.message).toBe("X-Road returned an error");
      expectNoMarkers(JSON.stringify(error.details));
      expectNoMarkers(loggedText());
    });

    it("masks the answer in the parse error entry", async () => {
      mockedAxios.mockResolvedValueOnce({
        data: `<SOAP-ENV:Envelope><a>${ANSWER_MARKER}</SOAP-ENV:Envelope>`,
      });

      await sendError(createProvider("PostPetition8"));

      expect(logEntry("send-to-trembita|parse-response-error")).toEqual({
        error: expect.any(String),
        response: "***",
        responseSoapMessage: "***",
      });
    });

    it.each([
      ["code", 100, "faultcode", "X-Road returned an error (code: ", ")"],
      ["description", 200, "faultstring", "X-Road returned an error: ", ""],
    ])("limits the %s to %i characters", async (_, limit, tag, head, tail) => {
      for (const [length, expected] of [
        [limit, "x".repeat(limit)],
        [limit + 1, `${"x".repeat(limit)}...`],
      ] as const) {
        mockedAxios.mockResolvedValueOnce({
          data: fault(`<${tag}>${"x".repeat(length)}</${tag}>`),
        });

        const error = await sendError(createProvider());

        expect(error.message).toBe(`${head}${expected}${tail}`);
      }
    });

    it("collapses whitespace in the description", async () => {
      mockedAxios.mockResolvedValueOnce({
        data: fault("<faultstring>\n\tfirst\r\n\t\tsecond  </faultstring>"),
      });

      const error = await sendError(createProvider());

      expect(error.message).toBe("X-Road returned an error: first second");
    });

    it("skips an empty FaultCode in favour of the fault code", async () => {
      mockedAxios.mockResolvedValueOnce({
        data: envelope(
          "<PetitionExchangeExpAnswer><FaultCode/></PetitionExchangeExpAnswer><SOAP-ENV:Fault><faultcode>Server</faultcode></SOAP-ENV:Fault>",
        ),
      });

      const error = await sendError(createProvider("PostPetition8"));

      expect(error.message).toBe("X-Road returned an error (code: Server)");
    });

    it("keeps credentials and content out of the error details", async () => {
      mockedAxios.mockResolvedValueOnce({
        data: fault(`<detail>${ANSWER_MARKER}</detail>`),
      });
      const provider = createProvider("PostPetition", {
        trembitaUrl:
          "https://url-user:url-password@trembita.example.com/soap?token=url-token",
      });

      const error = await sendError(provider);

      const { requestOptions } = error.details;
      expect(Object.keys(requestOptions).sort()).toEqual([
        "data",
        "headers",
        "method",
        "requestBodySizeInMB",
        "timeout",
        "url",
      ]);
      expect(requestOptions.url).toBe("https://trembita.example.com/soap");
      expect(requestOptions.data).toBe("***");
      for (const text of [JSON.stringify(error.details), loggedText()]) {
        expect(text).not.toMatch(/url-user|url-password|url-token/);
        expectNoMarkers(text);
      }
    });

    it("keeps the answer out of the log for a fault outside the fault rules", async () => {
      const answer = fault(`<faultstring>${ANSWER_MARKER}</faultstring>`);
      mockedAxios.mockResolvedValueOnce({ data: answer });

      const result = await createProvider("listMethods").send(markedData());

      expect(result).toEqual({
        request: undefined,
        response: answer,
        isDone: false,
      });
      expectNoMarkers(loggedText());
    });

    it("passes an HTTP error through unchanged", async () => {
      const failure = new Error("Request failed with status code 500");
      mockedAxios.mockRejectedValueOnce(failure);

      const error = await sendError(createProvider());

      expect(error).toBe(failure);
      expect(error.message).toBe("Request failed with status code 500");
      expectNoMarkers(loggedText());
    });
  });

  describe("with debug on", () => {
    it("logs the request and the answer of a successful send", async () => {
      mockedAxios.mockResolvedValueOnce({ data: doneAnswer });
      const provider = createProvider("PostPetition", { debug: true });

      const result = await provider.send(markedData());

      const sent = markedData().transformedData.soapMessage;
      expect(
        logEntry("send-to-trembita|request-options").requestOptions.data,
      ).toBe(sent);
      expect(logEntry("send-to-trembita|response").response).toBe(doneAnswer);
      expect(logEntry("send-to-trembita|parsed-response").response).toBe(
        doneAnswer,
      );
      expect(result.request).toEqual(expect.objectContaining({ data: sent }));
    });

    it("throws the complete answer and keeps the request in the details", async () => {
      const answer = fault(`<faultstring>${ANSWER_MARKER}</faultstring>`);
      mockedAxios.mockResolvedValueOnce({ data: answer });

      const error = await sendError(
        createProvider("PostPetition", { debug: true }),
      );

      expect(error.message).toBe(answer);
      expect(error.details.requestOptions.data).toBe(
        markedData().transformedData.soapMessage,
      );
      expect(logEntry("send-to-trembita|parsed-response|error").response).toBe(
        answer,
      );
    });
  });

  it("throws when the resolved service config has no soapAction", async () => {
    const options: XroadOptions = {
      ...baseOptions,
      trembitaHeader: {
        service: { soapAction: "", serviceCode: "PostPetition" },
      },
    };
    const provider = new XroadProvider(context, options);

    await expect(provider.send(buildData())).rejects.toThrow(
      "Trembita provider. Service soap action not defined.",
    );
  });
});

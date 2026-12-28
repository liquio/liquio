import React from 'react';
import Mustache from 'mustache';
import { useTranslate } from 'react-translate';

import EncryptedMessageRaw from 'modules/messages/components/EncryptedMessage';

import tokens from './tokens';

const TAGS: [string, string] = ['{{', '}}'];

interface MessageLike {
  messageCryptTypeId?: unknown;
  [key: string]: unknown;
}

interface SmartMessageProps {
  template: string;
  message?: MessageLike;
  [key: string]: unknown;
}

const renderToken = (
  [tokenName, tokenBody]: [string, string],
  index: number,
  t: (key: string, params: Record<string, string>) => string
) => {
  const TokenComponent = tokens[tokenName];

  if (!TokenComponent) {
    return <div key={index}>{t('UnknownToken', { name: tokenName })}</div>;
  }

  return <TokenComponent key={index} body={tokenBody} params={{ disableTabIndex: true }} />;
};

const SmartMessage = ({ template, message, ...rest }: SmartMessageProps) => {
  const t = useTranslate('MessagePage');

  if (message && message.messageCryptTypeId) {
    return <EncryptedMessageRaw {...(rest as Record<string, unknown>)} message={message} />;
  }

  try {
    return Mustache.parse(template, TAGS).map((token, index) =>
      renderToken(token as unknown as [string, string], index, t)
    );
  } catch (e) {
    return `Template error => ${(e as Error).message}`;
  }
};

export default SmartMessage;

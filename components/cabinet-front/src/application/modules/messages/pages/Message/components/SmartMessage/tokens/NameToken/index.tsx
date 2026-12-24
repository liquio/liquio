import React from 'react';
import { useTranslate } from 'react-translate';
import widgets from './widgets';

interface NameTokenProps {
  body: string;
}

const NameToken = ({ body }: NameTokenProps) => {
  const t = useTranslate('MessagePage');
  const [widgetName, params] = body.split('=');

  const WidgetComponent = widgets[widgetName];

  if (!WidgetComponent) {
    return <div>{t('UnknownWidget', { name: widgetName })}</div>;
  }

  return <WidgetComponent params={params} />;
};

export default NameToken;

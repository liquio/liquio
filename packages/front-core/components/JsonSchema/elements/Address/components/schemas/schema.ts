interface SchemaParams {
  required?: unknown;
}

export default (
  { required }: SchemaParams,
  t: (key: string) => string,
): Record<string, unknown> => ({
  type: 'object',
  properties: {
    ATU: {
      type: 'object',
      control: 'register',
      multiple: false,
      allVisibleRequired: required,
      cleanWhenHidden: true,
      properties: {
        region: {
          keyId: 408,
          description: t('RegionOrCapitalCities'),
        },
        district: {
          keyId: 410,
          description: t('CityOrDistrict'),
          sample:
            `<div style='background: #FFF4D7; padding: 10px 15px 10px 15px'>${t('CurrentNameHint')}</div>`,
        },
        city: {
          keyId: 411,
          description: t('VillageOrCityDistrict'),
          sample:
            `<div style='background: #FFF4D7; padding: 10px 15px 10px 15px'>${t('CurrentNameHint')}</div>`,
        },
      },
      checkRequired: '(value, step, document, parent) => parent.required',
      checkHidden: '(value, step, document, parent) => parent.hidden',
    },
    street: {
      cleanWhenHidden: true,
      checkRequired: '(value, step, document, parent) => parent.required',
      checkHidden: '(value, step, document, parent) => parent.hidden',
    },
    building: {
      type: 'string',
      description: t('Building'),
      cleanWhenHidden: true,
      checkValid: [
        {
          isValid:
            '(value, step, document, parent) => value && value.length <= 10',
          errorText: t('MaxLength'),
        },
        {
          isValid:
            '(value, step, document, parent) => value && !/[-]{2,}/.test(value) && !/[ ]{2,}/.test(value) ',
          errorText: t('RepeatedDashOrSpace'),
        },
      ],
      checkRequired:
        '(value, step, document, parent, propertySchema, parentSchema) => parent.required',
      checkHidden: '(value, step, document, parent) => parent.hidden',
    },
    korpus: {
      type: 'string',
      description: t('Block'),
      cleanWhenHidden: true,
      checkValid: [
        {
          isValid:
            '(value, step, document, parent) => value && value.length <= 10',
          errorText: t('MaxLength'),
        },
        {
          isValid:
            '(value, step, document, parent) => value && !/[-]{2,}/.test(value) && !/[ ]{2,}/.test(value) ',
          errorText: t('RepeatedDashOrSpace'),
        },
      ],
      checkHidden:
        "(value, step, document, parent) => (parent && parent.isPrivateHouse && parent.isPrivateHouse[0] === 'приватний будинок') || parent.hidden",
    },
    isPrivateHouse: {
      type: 'array',
      control: 'checkbox.group',
      width: '50%',
      secondary: true,
      rowDirection: true,
      cleanWhenHidden: true,
      withIndex: false,
      items: [
        {
          id: 'приватний будинок',
          title: t('PrivateHouse'),
        },
      ],
      checkHidden: '(value, step, document, parent) => parent.hidden',
    },
    apt: {
      type: 'string',
      description: t('ApartmentNumber'),
      cleanWhenHidden: true,
      checkValid: [
        {
          isValid:
            '(value, step, document, parent) => value && value.length <= 10',
          errorText: t('MaxLength'),
        },
        {
          isValid:
            '(value, step, document, parent) => value && !/[-]{2,}/.test(value) && !/[ ]{2,}/.test(value) ',
          errorText: t('RepeatedDashOrSpace'),
        },
      ],
      checkRequired:
        "(value, step, document, parent) => !(parent && parent.isPrivateHouse && parent.isPrivateHouse[0] === 'приватний будинок') && parent.required",
      checkHidden:
        "(value, step, document, parent) => (parent && parent.isPrivateHouse && parent.isPrivateHouse[0] === 'приватний будинок') || parent.hidden",
    },
    index: {
      type: 'string',
      description: t('PostalCode'),
      mask: '99999',
      cleanWhenHidden: true,
      sample:
        `<div style='display: inline-flex; background: #FFF4D7; padding: 10px 15px 10px 15px'><a href='https://index.ukrposhta.ua/find-post-index' target='_blank' style='color:#000000;'>${t('FindPostalCode')}</a></div></div>`,
      checkValid: [
        {
          isValid: '(value, step, document) => value && value.length === 5',
          errorText: t('PostalCodeLength'),
        },
      ],
      checkHidden: '(value, step, document, parent) => parent.hidden',
      checkRequired: '(value, step, document, parent) => parent.required',
    },
  },
});

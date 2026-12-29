import theme from 'theme';

interface CalcTriggersParams {
  stepName: string;
  isArray?: boolean;
  isPopup?: boolean;
  // Passed by the one caller (`separatedRegisters.tsx`) but never read by this
  // function — a pre-existing unused argument, preserved as-is.
  hidden?: unknown;
}

const calcTriggers = ({ stepName, isArray, isPopup }: CalcTriggersParams) => {
  const isArrayOrPopup = isArray || isPopup;

  const commonTriggers = [
    {
      source: `${stepName}.isPrivateHouse`,
      target: [`${stepName}.apt.index`, `${stepName}.building.index`],
      calculate: '() => undefined',
    },
  ];

  if (isArrayOrPopup) {
    return [
      ...commonTriggers,
      {
        source: `${stepName}.region`,
        target: `${stepName}.district`,
        calculate: '() => undefined',
      },
      {
        source: `${stepName}.region`,
        target: `${stepName}.city`,
        calculate: '() => undefined',
      },
      {
        source: `${stepName}.region`,
        target: `${stepName}.street`,
        calculate: '() => undefined',
      },
      {
        source: `${stepName}.district`,
        target: `${stepName}.city`,
        calculate: '() => undefined',
      },
      {
        source: `${stepName}.district`,
        target: `${stepName}.street`,
        calculate: '() => undefined',
      },
      {
        source: `${stepName}.city`,
        target: `${stepName}.street`,
        calculate: '() => undefined',
      },
    ];
  } else {
    return [
      ...commonTriggers,
      {
        source: `${stepName}.ATU`,
        target: `${stepName}.street`,
        calculate: '() => undefined',
      },
      {
        source: `${stepName}.region`,
        target: `${stepName}.district`,
        calculate: '() => undefined',
      },
      {
        source: `${stepName}.region`,
        target: `${stepName}.city`,
        calculate: '() => undefined',
      },
      {
        source: `${stepName}.region`,
        target: `${stepName}.street`,
        calculate: '() => undefined',
      },
      {
        source: `${stepName}.district`,
        target: `${stepName}.city`,
        calculate: '() => undefined',
      },
      {
        source: `${stepName}.district`,
        target: `${stepName}.street`,
        calculate: '() => undefined',
      },
      {
        source: `${stepName}.city`,
        target: `${stepName}.street`,
        calculate: '() => undefined',
      },
    ];
  }
};

interface DefaultSchemaParams {
  stepName: string;
  withNamedObjects?: boolean | null;
  allVisibleStreet?: boolean;
  recordsTree?: boolean;
  hidden?: unknown;
  isArray?: boolean;
  isPopup?: boolean;
  indexHidden?: unknown;
  hiddenFunction?: unknown;
  requiredFunction?: unknown;
}

const defaultSchema = (
  {
    stepName,
    withNamedObjects,
    allVisibleStreet,
    recordsTree,
    hidden,
    isArray,
    isPopup,
    indexHidden,
    hiddenFunction,
    requiredFunction,
  }: DefaultSchemaParams,
  t: (key: string) => string,
): Record<string, unknown> => {
  const isArrayOrPopup = isArray || isPopup;
  // A row of an array finds its values at `parentPath`, which `search` is given
  const inRow = isArray && !isPopup;
  let atu: Record<string, unknown> = {};
  let streetControl: Record<string, unknown> = {};
  const path = isArrayOrPopup ? 'data.' : `data.${stepName}.`;
  const listenedValuesForStreet = isArrayOrPopup ? '' : `${stepName}.`;
  const stepDetails = 'parentValue';
  const checkRequired = isArrayOrPopup && requiredFunction ? requiredFunction : `() => !${hidden}`;
  const checkHiddenRegion = isArrayOrPopup
    ? '(a, b, c, parentValue) => { if (!parentValue?.region && !parentValue?.region?.atuId) {return true}; return false; }'
    : '(value, parentValue, document) => { if (!parentValue?.region && !parentValue?.region?.atuId) {return true}; return false; }';
  const checkHiddendCity = isArrayOrPopup
    ? '(a, b, c, parentValue) => { if (!parentValue?.district && !parentValue?.district?.atuId) {return true}; return false;}'
    : '(value, parentValue, document) => { if (!parentValue?.district && !parentValue?.district?.atuId) {return true}; return false;}';
  const checkHidden =
    isArrayOrPopup && hiddenFunction ? hiddenFunction : `() => ${hidden}`;
  const checkApt = `(a, b, c, parentValue) => { const house = !(parentValue && parentValue.isPrivateHouse && parentValue.isPrivateHouse[0] === 'приватний будинок'); if (!house) {return false} return !${hidden}}`;
  const checkHiddenStreet = inRow && recordsTree
    ? `(a, b, c, parentValue) =>{ if(${allVisibleStreet}) return false; if(parentValue?.ATU?.district?.atuId && parentValue?.ATU?.propertiesHasOptions?.city === false) return false; if(parentValue?.ATU?.district?.atuId && parentValue?.ATU?.propertiesHasOptions?.city !== false && parentValue?.ATU?.city?.atuId) return false; return true;}`
    : isArrayOrPopup
    ? `(a, b, c, parentValue) =>{ if(${allVisibleStreet}) return false; if(parentValue?.district?.atuId && parentValue?.city === false) return false; if(parentValue?.district?.atuId && parentValue?.city !== false && parentValue?.city?.atuId) return false; return true;}`
    : recordsTree
    ? `(a, parentValue, c ) =>{ if (${hidden}) return true; if(${allVisibleStreet}) return false; if(parentValue?.ATU?.district?.atuId && parentValue?.ATU?.propertiesHasOptions?.city === false) return false; if(parentValue?.ATU?.district?.atuId && parentValue?.ATU?.propertiesHasOptions?.city !== false && parentValue?.ATU?.city?.atuId) return false; return true;}`
    : `(a, parentValue, c ) =>{ if (${hidden}) return true; if(${allVisibleStreet}) return false; if(parentValue?.district?.atuId && parentValue?.city === false) return false; if(parentValue?.district?.atuId && parentValue?.city !== false && parentValue?.city?.atuId) return false; return true;}`;
  switch (recordsTree) {
    case false: {
      atu = {
        region: {
          type: 'object',
          control: 'register',
          keyId: 408,
          description: t('RegionOrKyiv'),
          checkRequired: checkRequired,
          cleanWhenHidden: true,
          filtersFromSchema: true,
          checkHidden: checkHidden,
          indexedSort: {
            'sort[data.name]': 'asc',
          },
        },
        district: {
          type: 'object',
          control: 'register',
          keyId: 410,
          description: t('SettlementOrDistrict'),
          checkRequired: checkRequired,
          markWhenEmpty: true,
          filtersFromSchema: true,
          cleanWhenHidden: true,
          address: true,
          controlInArray: isArrayOrPopup,
          forceInit: true,
          isPopup: isPopup && !isArray,
          controlInPopup: isPopup && !isArray,
          checkHidden: checkHiddenRegion,
          listenedValuesForRequest: [isArray ? 'region' : `${stepName}.region`],
          indexedSort: {
            'sort[data.name]': 'asc',
          },
          search: inRow
            ? "(data, objectPath, parentPath) => {const res = objectPath.get(data, parentPath); return res?.region?.atuId || 'unknown'; }"
            : `(data, objectPath) => {const res = objectPath.get(data, '${
                isPopup ? '' : stepName
              }'); return res.region && res.region.atuId  || 'unknown'; }`,
        },
        city: {
          control: 'register',
          keyId: 411,
          description: t('VillageOrCityDistrict'),
          checkRequired: checkRequired,
          markWhenEmpty: true,
          filtersFromSchema: true,
          cleanWhenHidden: true,
          forceInit: true,
          address: true,
          isPopup: isPopup && !isArray,
          controlInPopup: isPopup && !isArray,
          controlInArray: isArrayOrPopup,
          checkHidden: checkHiddendCity,
          listenedValuesForRequest: [
            isArray ? 'district' : `${stepName}.district`,
          ],
          indexedSort: {
            'sort[data.type]': 'asc',
          },
          search: inRow
            ? "(data, objectPath, parentPath) => {const res = objectPath.get(data, parentPath); return res?.district?.atuId || 'unknown'; }"
            : `(data, objectPath) => {const res = objectPath.get(data, '${
                isPopup ? '' : stepName
              }'); return res.district && res.district.atuId  || 'unknown'; }`,
        },
      };
      break;
    }
    case true: {
      atu = {
        ATU: {
          type: 'object',
          control: 'register',
          cleanWhenHidden: true,
          allVisibleRequired: true,
          hidden: hidden,
          properties: {
            region: {
              keyId: 408,
              description: t('RegionOrKyiv'),
            },
            district: {
              keyId: 410,
              description: t('CityOrDistrict'),
            },
            city: {
              keyId: 411,
              description: t('Village'),
            },
          },
          required: [],
        },
      };
      break;
    }
    default: {
      break;
    }
  }

  // How `search` of the street starts: what it takes and where the values are
  const rowParams = '(data, objectPath, parentPath)';
  const [treeParams, treeValues] = inRow
    ? [rowParams, 'objectPath.get(data, parentPath)?.ATU?.']
    : ['(data)', `${path}ATU?.`];

  const recordsTreeStreetSearch = `${treeParams} => {
        const regionId = ${treeValues}region?.atuId;
        const districtId = ${treeValues}district?.atuId;
        const cityId = ${treeValues}city?.atuId;
        return [regionId, districtId, cityId].filter(Boolean).length ? [regionId, districtId, cityId].filter(Boolean) : 'unknown';
    }`;

  const streetSearch = `${inRow ? rowParams : '(data, objectPath)'} => {
        const res = objectPath.get(data, ${inRow ? 'parentPath' : `'${isPopup ? '' : stepName}'`});
        const regionId = res?.region?.atuId;
        const districtId = res?.district?.atuId;
        const cityId = res?.city?.atuId;
        return [regionId, districtId, cityId].filter(Boolean).length ? [regionId, districtId, cityId].filter(Boolean) : 'unknown';
    }`;

  const recordsTreeListened = [
    `${listenedValuesForStreet}ATU.region`,
    `${listenedValuesForStreet}ATU.district`,
    `${listenedValuesForStreet}ATU.city`,
  ];

  const listenedValuesForRequest = [
    `${listenedValuesForStreet}region`,
    `${listenedValuesForStreet}district`,
    `${listenedValuesForStreet}city`,
  ];

  switch (withNamedObjects) {
    case null: {
      streetControl = {
        control: 'form.group',
        blockDisplay: false,
        outlined: false,
        hidden: hidden,
        cleanWhenHidden: true,
        properties: {
          streetType: {
            type: 'string',
            width: '60%',
            description: t('StreetType'),
            options: [
              {
                id: 'вулиця',
                name: 'вулиця',
              },
              {
                id: 'провулок',
                name: 'провулок',
              },
              {
                id: 'площа',
                name: 'площа',
              },
              {
                id: 'проспект',
                name: 'проспект',
              },
              {
                id: 'бульвар',
                name: 'бульвар',
              },
              {
                id: 'тупік',
                name: 'тупік',
              },
              {
                id: 'узвіз',
                name: 'узвіз',
              },
              {
                id: 'набережна',
                name: 'набережна',
              },
              {
                id: 'шосе',
                name: 'шосе',
              },
              {
                id: 'мікрорайон',
                name: 'мікрорайон',
              },
              {
                id: 'житловий комплекс',
                name: 'житловий комплекс',
              },
              {
                id: 'жилий масив',
                name: 'жилий масив',
              },
              {
                id: 'проїзд',
                name: 'проїзд',
              },
              {
                id: 'майдан',
                name: 'майдан',
              },
              {
                id: 'квартал',
                name: 'квартал',
              },
              {
                id: "в'їзд",
                name: "в'їзд",
              },
              {
                id: 'інше',
                name: 'інше',
              },
            ],
          },
          streetName: {
            type: 'string',
            description: t('StreetName'),
            checkValid: [
              {
                isValid:
                  "(propertyValue, stepValue, documentValue) => /^[-'‘’\" /А-ЩЬЮЯҐЄІЇа-щьюяґєії0-9]+$/.test(propertyValue)",
                errorText: 
                  t('StreetNameCharacters'),
              },
              {
                isValid:
                  "(propertyValue, stepValue, documentValue) => propertyValue && propertyValue !== '-' && propertyValue !== '–' && propertyValue !== '—' && propertyValue !== '\\'' &&  propertyValue !== ' '",
                errorText: t('StreetNameLetters'),
              },
              {
                isValid:
                  '(propertyValue, stepValue, documentValue) => propertyValue && !/[-]{2,}/.test(propertyValue) && !/[ ]{2,}/.test(propertyValue) ',
                errorText: 
                  t('RepeatedDashOrSpace'),
              },
            ],
            checkRequired: checkRequired,
          },
        },
        required: ['streetType', 'streetName'],
      };
      break;
    }
    case true: {
      streetControl = {
        type: 'object',
        control: 'register',
        keyId: 450,
        description: t('StreetName'),
        filtersType: 'or',
        autocomplete: true,
        autocompleteField: 'name',
        cleanWhenHidden: true,
        markWhenEmpty: true,
        filtersFromSchema: true,
        checkRequired: checkRequired,
        checkHidden: checkHiddenStreet,
        allVisibleStreet: allVisibleStreet,
        isPopup: isPopup && !isArray,
        address: true,
        listenedValuesForRequest: recordsTree
          ? recordsTreeListened
          : listenedValuesForRequest,
        indexedSort: {
          'sort[data.name]': 'asc',
        },
        search: recordsTree ? recordsTreeStreetSearch : streetSearch,
      };
      break;
    }
    case false: {
      streetControl = {
        type: 'object',
        control: 'register',
        keyId: 412,
        description: t('StreetName'),
        filtersType: 'or',
        autocomplete: true,
        autocompleteField: 'name',
        cleanWhenHidden: true,
        markWhenEmpty: true,
        filtersFromSchema: true,
        forceInit: true,
        checkHidden: checkHiddenStreet,
        checkRequired: checkRequired,
        allVisibleStreet: allVisibleStreet,
        isPopup: isPopup && !isArray,
        address: true,
        listenedValuesForRequest: recordsTree
          ? recordsTreeListened
          : listenedValuesForRequest,
        indexedSort: {
          'sort[data.name]': 'asc',
        },
        search: recordsTree ? recordsTreeStreetSearch : streetSearch,
      };
      break;
    }
    default: {
      break;
    }
  }

  const backgroundColor = (theme as Record<string, unknown>)?.indexBg || '#FFF4D7';

  return {
    type: 'object',
    properties: {
      ...atu,
      street: streetControl,
      building: {
        control: 'form.group',
        blockDisplay: false,
        outlined: false,
        checkHidden: checkHidden,
        cleanWhenHidden: true,
        address: true,
        properties: {
          building: {
            type: 'string',
            checkRequired: checkRequired,
            description: t('Building'),
            width: '50%',
            checkValid: [
              {
                isValid:
                  '(propertyValue, stepValue, documentValue) => propertyValue && propertyValue.length <= 10',
                errorText: t('MaxLength'),
              },
              {
                isValid:
                  '(propertyValue, stepValue, documentValue) => propertyValue && !/[-]{2,}/.test(propertyValue) && !/[ ]{2,}/.test(propertyValue) ',
                errorText: 
                  t('RepeatedDashOrSpace'),
              },
            ],
          },
          korpus: {
            type: 'string',
            description: t('Block'),
            width: '50%',
            address: true,
            cleanWhenHidden: true,
            checkValid: [
              {
                isValid:
                  '(propertyValue, stepValue, documentValue) => propertyValue && propertyValue.length <= 10',
                errorText: t('MaxLength'),
              },
              {
                isValid:
                  '(propertyValue, stepValue, documentValue) => propertyValue && !/[-]{2,}/.test(propertyValue) && !/[ ]{2,}/.test(propertyValue) ',
                errorText: 
                  t('RepeatedDashOrSpace'),
              },
            ],
            checkHidden: '(propertyData, pageObject, allStepsData, parentValue) => { return (parentValue && parentValue.isPrivateHouse && parentValue.isPrivateHouse[0] === \'приватний будинок\')}',
          },
          index: {
            type: 'string',
            description: t('PostalCode'),
            address: true,
            checkRequired: `(propertyData, pageObject, allStepsData, parentValue) => { if (${hidden}) { return false; }  return (parentValue && parentValue.isPrivateHouse && parentValue.isPrivateHouse[0] === 'приватний будинок'); }`,
            sample: `<div style='display: inline-flex; background: ${backgroundColor}; padding: 10px 15px 10px 15px'><a href='https://index.ukrposhta.ua/find-post-index' target='_blank' style='color:#000000;'>${t('FindPostalCode')}</a></div></div>`,
            width: '50%',
            checkValid: [
              {
                isValid:
                  '(propertyValue, stepValue, documentValue) => propertyValue && propertyValue.length === 5',
                errorText: t('PostalCodeLength'),
              },
            ],
            mask: '99999',
            checkHidden: `(propertyData, pageObject, allStepsData, parentValue) => { return  !(${stepDetails} && ${stepDetails}.isPrivateHouse && ${stepDetails}.isPrivateHouse[0] === 'приватний будинок')}`,
          },
        },
        required: [],
      },
      isPrivateHouse: {
        type: 'array',
        control: 'checkbox.group',
        width: '50%',
        secondary: true,
        withIndex: true,
        address: true,
        indexHidden,
        checkHidden: checkHidden,
        cleanWhenHidden: true,
        items: [
          {
            id: 'приватний будинок',
            title: t('PrivateHouse'),
          },
        ],
        rowDirection: true,
      },
      apt: {
        control: 'form.group',
        blockDisplay: false,
        outlined: false,
        checkHidden: checkHidden,
        cleanWhenHidden: true,
        properties: {
          apt: {
            type: 'string',
            description: t('ApartmentNumber'),
            width: '50%',
            cleanWhenHidden: true,
            address: true,
            checkValid: [
              {
                isValid:
                  '(propertyValue, stepValue, documentValue) => propertyValue && propertyValue.length <= 10',
                errorText: t('MaxLength'),
              },
              {
                isValid:
                  '(propertyValue, stepValue, documentValue) => propertyValue && !/[-]{2,}/.test(propertyValue) && !/[ ]{2,}/.test(propertyValue) ',
                errorText: 
                  t('RepeatedDashOrSpace'),
              },
            ],
            checkHidden: `(propertyData, pageObject, allStepsData, parentValue) => { return (${stepDetails} && ${stepDetails}.isPrivateHouse && ${stepDetails}.isPrivateHouse[0] === 'приватний будинок')}`,
            checkRequired: isArray
              ? checkApt
              : `(propertyData, pageObject, allStepsData, parentValue) => { if (${hidden}) { return false; } return !(parentValue && parentValue.isPrivateHouse && parentValue.isPrivateHouse[0] === 'приватний будинок')}`,
          },
          index: {
            type: 'string',
            description: t('PostalCode'),
            address: true,
            width: '50%',
            checkRequired: isArray
              ? checkApt
              : `(value, pageObject, allStepsData, parentValue) => { if (${hidden}) { return false; } return !parentValue?.isPrivateHouse || parentValue?.isPrivateHouse[0] !== 'приватний будинок';}`,
            sample: `<div style='display: inline-flex; background: ${backgroundColor}; padding: 10px 15px 10px 15px'><a href='https://index.ukrposhta.ua/find-post-index' target='_blank' style='color:#000000;'>${t('FindPostalCode')}</a></div></div>`,
            checkValid: [
              {
                isValid:
                  '(propertyValue, stepValue, documentValue) => propertyValue && propertyValue.length === 5',
                errorText: t('PostalCodeLength'),
              },
            ],
            mask: '99999',
            checkHidden: `(propertyData, pageObject, allStepsData, parentValue) => { return (${stepDetails} && ${stepDetails}.isPrivateHouse && ${stepDetails}.isPrivateHouse[0] === 'приватний будинок')}`,
          },
        },
        required: [],
      },
    },
  };
};

export { calcTriggers, defaultSchema };

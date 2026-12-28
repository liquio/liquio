// What the builders returned when the Ukrainian texts were written in them.
// The theme is empty here, so backgrounds have their default colour.

const sample1 =
  "<div style='background: #FFF4D7; padding: 10px 15px 10px 15px'>Назва має бути актуальною (враховуючи перейменування)</div>";

const checkValid1 = [
  {
    isValid: '(value, step, document, parent) => value && value.length <= 10',
    errorText: 'Може містити не більше, ніж 10 символів'
  },
  {
    isValid:
      '(value, step, document, parent) => value && !/[-]{2,}/.test(value) && !/[ ]{2,}/.test(value) ',
    errorText: 'Не може містити більше одного дефісу чи пробілу підряд'
  }
];

const checkHidden1 =
  "(value, step, document, parent) => (parent && parent.isPrivateHouse && parent.isPrivateHouse[0] === 'приватний будинок') || parent.hidden";

const sample2 =
  "<div style='display: inline-flex; background: #FFF4D7; padding: 10px 15px 10px 15px'><a href='https://index.ukrposhta.ua/find-post-index' target='_blank' style='color:#000000;'>Дізнатись свій індекс</a></div></div>";

const region1 = {
  type: 'object',
  control: 'register',
  keyId: 408,
  description: 'Область або м. Київ',
  checkRequired: '() => !false',
  cleanWhenHidden: true,
  filtersFromSchema: true,
  checkHidden: '() => false',
  indexedSort: { 'sort[data.name]': 'asc' }
};

const district1 = {
  type: 'object',
  control: 'register',
  keyId: 410,
  description: 'Населений пункт або район',
  checkRequired: '() => !false',
  markWhenEmpty: true,
  filtersFromSchema: true,
  cleanWhenHidden: true,
  address: true,
  controlInArray: undefined,
  forceInit: true,
  isPopup: undefined,
  controlInPopup: undefined,
  checkHidden:
    '(value, parentValue, document) => { if (!parentValue?.region && !parentValue?.region?.atuId) {return true}; return false; }',
  listenedValuesForRequest: ['step.region'],
  indexedSort: { 'sort[data.name]': 'asc' },
  search:
    "(data, objectPath) => {const res = objectPath.get(data, 'step'); return res.region && res.region.atuId  || 'unknown'; }"
};

const city1 = {
  control: 'register',
  keyId: 411,
  description: 'Село, селище, район міста',
  checkRequired: '() => !false',
  markWhenEmpty: true,
  filtersFromSchema: true,
  cleanWhenHidden: true,
  forceInit: true,
  address: true,
  isPopup: undefined,
  controlInPopup: undefined,
  controlInArray: undefined,
  checkHidden:
    '(value, parentValue, document) => { if (!parentValue?.district && !parentValue?.district?.atuId) {return true}; return false;}',
  listenedValuesForRequest: ['step.district'],
  indexedSort: { 'sort[data.type]': 'asc' },
  search:
    "(data, objectPath) => {const res = objectPath.get(data, 'step'); return res.district && res.district.atuId  || 'unknown'; }"
};

const streetType1 = {
  type: 'string',
  width: '60%',
  description: 'Тип вулиці',
  options: [
    { id: 'вулиця', name: 'вулиця' },
    { id: 'провулок', name: 'провулок' },
    { id: 'площа', name: 'площа' },
    { id: 'проспект', name: 'проспект' },
    { id: 'бульвар', name: 'бульвар' },
    { id: 'тупік', name: 'тупік' },
    { id: 'узвіз', name: 'узвіз' },
    { id: 'набережна', name: 'набережна' },
    { id: 'шосе', name: 'шосе' },
    { id: 'мікрорайон', name: 'мікрорайон' },
    { id: 'житловий комплекс', name: 'житловий комплекс' },
    { id: 'жилий масив', name: 'жилий масив' },
    { id: 'проїзд', name: 'проїзд' },
    { id: 'майдан', name: 'майдан' },
    { id: 'квартал', name: 'квартал' },
    { id: "в'їзд", name: "в'їзд" },
    { id: 'інше', name: 'інше' }
  ]
};

const item1 = {
  isValid:
    '(propertyValue, stepValue, documentValue) => propertyValue && !/[-]{2,}/.test(propertyValue) && !/[ ]{2,}/.test(propertyValue) ',
  errorText: 'Не може містити більше одного дефісу чи пробілу підряд'
};

const streetName1 = {
  type: 'string',
  description: 'Назва вулиці',
  checkValid: [
    {
      isValid:
        '(propertyValue, stepValue, documentValue) => /^[-\'‘’" /А-ЩЬЮЯҐЄІЇа-щьюяґєії0-9]+$/.test(propertyValue)',
      errorText: 'Може містити тільки українські літери, цифри, дефіс, пробіл та лапки'
    },
    {
      isValid:
        "(propertyValue, stepValue, documentValue) => propertyValue && propertyValue !== '-' && propertyValue !== '–' && propertyValue !== '—' && propertyValue !== '\\'' &&  propertyValue !== ' '",
      errorText: 'Має містити букви'
    },
    item1
  ],
  checkRequired: '() => !false'
};

const checkValid2 = [
  {
    isValid:
      '(propertyValue, stepValue, documentValue) => propertyValue && propertyValue.length <= 10',
    errorText: 'Може містити не більше, ніж 10 символів'
  },
  item1
];

const checkHidden2 =
  "(propertyData, pageObject, allStepsData, parentValue) => { return (parentValue && parentValue.isPrivateHouse && parentValue.isPrivateHouse[0] === 'приватний будинок')}";

const checkValid3 = [
  {
    isValid:
      '(propertyValue, stepValue, documentValue) => propertyValue && propertyValue.length === 5',
    errorText: 'Має містити 5 цифр'
  }
];

const building1 = {
  control: 'form.group',
  blockDisplay: false,
  outlined: false,
  checkHidden: '() => false',
  cleanWhenHidden: true,
  address: true,
  properties: {
    building: {
      type: 'string',
      checkRequired: '() => !false',
      description: 'Будинок',
      width: '50%',
      checkValid: checkValid2
    },
    korpus: {
      type: 'string',
      description: 'Корпус',
      width: '50%',
      address: true,
      cleanWhenHidden: true,
      checkValid: checkValid2,
      checkHidden: checkHidden2
    },
    index: {
      type: 'string',
      description: 'Індекс',
      address: true,
      checkRequired:
        "(propertyData, pageObject, allStepsData, parentValue) => { if (false) { return false; }  return (parentValue && parentValue.isPrivateHouse && parentValue.isPrivateHouse[0] === 'приватний будинок'); }",
      sample: sample2,
      width: '50%',
      checkValid: checkValid3,
      mask: '99999',
      checkHidden:
        "(propertyData, pageObject, allStepsData, parentValue) => { return  !(parentValue && parentValue.isPrivateHouse && parentValue.isPrivateHouse[0] === 'приватний будинок')}"
    }
  },
  required: []
};

const isPrivateHouse1 = {
  type: 'array',
  control: 'checkbox.group',
  width: '50%',
  secondary: true,
  withIndex: true,
  address: true,
  indexHidden: undefined,
  checkHidden: '() => false',
  cleanWhenHidden: true,
  items: [{ id: 'приватний будинок', title: 'приватний будинок' }],
  rowDirection: true
};

const apt1 = {
  control: 'form.group',
  blockDisplay: false,
  outlined: false,
  checkHidden: '() => false',
  cleanWhenHidden: true,
  properties: {
    apt: {
      type: 'string',
      description: 'Номер квартири',
      width: '50%',
      cleanWhenHidden: true,
      address: true,
      checkValid: checkValid2,
      checkHidden: checkHidden2,
      checkRequired:
        "(propertyData, pageObject, allStepsData, parentValue) => { if (false) { return false; } return !(parentValue && parentValue.isPrivateHouse && parentValue.isPrivateHouse[0] === 'приватний будинок')}"
    },
    index: {
      type: 'string',
      description: 'Індекс',
      address: true,
      width: '50%',
      checkRequired:
        "(value, pageObject, allStepsData, parentValue) => { if (false) { return false; } return !parentValue?.isPrivateHouse || parentValue?.isPrivateHouse[0] !== 'приватний будинок';}",
      sample: sample2,
      checkValid: checkValid3,
      mask: '99999',
      checkHidden: checkHidden2
    }
  },
  required: []
};

const homeDistrict1 = {
  type: 'object',
  control: 'register',
  keyId: 410,
  description: 'Населений пункт або район',
  checkRequired: '() => !false',
  markWhenEmpty: true,
  filtersFromSchema: true,
  cleanWhenHidden: true,
  address: true,
  controlInArray: undefined,
  forceInit: true,
  isPopup: undefined,
  controlInPopup: undefined,
  checkHidden:
    '(value, parentValue, document) => { if (!parentValue?.homeRegion && !parentValue?.homeRegion?.atuId) {return true}; return false; }',
  listenedValuesForRequest: ['step.homeRegion'],
  indexedSort: { 'sort[data.name]': 'asc' },
  search: "(data) => { return data.step.homeRegion && data.step.homeRegion.atuId  || 'unknown'; }"
};

const homeCity1 = {
  control: 'register',
  keyId: 411,
  description: 'Село, селище, район міста',
  checkRequired: '() => !false',
  markWhenEmpty: true,
  filtersFromSchema: true,
  cleanWhenHidden: true,
  forceInit: true,
  address: true,
  isPopup: undefined,
  controlInPopup: undefined,
  controlInArray: undefined,
  checkHidden:
    '(value, parentValue, document) => { if (!parentValue?.homeDistrict && !parentValue?.homeDistrict?.atuId) {return true}; return false;}',
  listenedValuesForRequest: ['step.homeDistrict'],
  indexedSort: { 'sort[data.type]': 'asc' },
  search:
    "(data) => { return data.step.homeDistrict && data.step.homeDistrict.atuId  || 'unknown'; }"
};

const checkHidden3 =
  "(propertyData, pageObject, allStepsData, parentValue) => { return (parentValue && parentValue.homeIsPrivateHouse && parentValue.homeIsPrivateHouse[0] === 'приватний будинок')}";

const homeBuilding1 = {
  control: 'form.group',
  blockDisplay: false,
  outlined: false,
  checkHidden: '() => false',
  cleanWhenHidden: true,
  address: true,
  properties: {
    building: {
      type: 'string',
      checkRequired: '() => !false',
      description: 'Будинок',
      cleanWhenHidden: true,
      address: true,
      width: '50%',
      checkValid: checkValid2
    },
    korpus: {
      type: 'string',
      description: 'Корпус',
      width: '50%',
      address: true,
      cleanWhenHidden: true,
      checkValid: checkValid2,
      checkHidden: checkHidden3
    },
    index: {
      type: 'string',
      description: 'Індекс',
      address: true,
      checkRequired:
        "(propertyData, pageObject, allStepsData, parentValue) => { if (false) { return false; }  return (parentValue && parentValue.homeIsPrivateHouse && parentValue.homeIsPrivateHouse[0] === 'приватний будинок'); }",
      sample: sample2,
      width: '50%',
      checkValid: checkValid3,
      mask: '99999',
      checkHidden:
        "(propertyData, pageObject, allStepsData, parentValue) => { return  !(parentValue && parentValue.homeIsPrivateHouse && parentValue.homeIsPrivateHouse[0] === 'приватний будинок')}"
    }
  },
  required: []
};

const homeApt1 = {
  control: 'form.group',
  blockDisplay: false,
  outlined: false,
  checkHidden: '() => false',
  cleanWhenHidden: true,
  properties: {
    apt: {
      type: 'string',
      description: 'Номер квартири',
      cleanWhenHidden: true,
      width: '50%',
      address: true,
      checkValid: checkValid2,
      checkHidden: checkHidden3,
      checkRequired:
        "(propertyData, pageObject, allStepsData, parentValue) => { if (false) { return false; } return !(parentValue && parentValue.homeIsPrivateHouse && parentValue.homeIsPrivateHouse[0] === 'приватний будинок')}"
    },
    index: {
      type: 'string',
      description: 'Індекс',
      width: '50%',
      address: true,
      checkRequired:
        "(value, pageObject, allStepsData, parentValue) => { if (false) { return false; } return !parentValue?.homeIsPrivateHouse || parentValue?.homeIsPrivateHouse[0] !== 'приватний будинок';}",
      sample: sample2,
      checkValid: checkValid3,
      mask: '99999',
      checkHidden: checkHidden3
    }
  },
  required: []
};

const ATU1 = {
  type: 'object',
  control: 'register',
  cleanWhenHidden: true,
  allVisibleRequired: true,
  hidden: false,
  properties: {
    region: { keyId: 408, description: 'Область або м. Київ' },
    district: { keyId: 410, description: 'Місто або район' },
    city: { keyId: 411, description: 'Село, селище' }
  },
  required: []
};

export default {
  schema: {
    type: 'object',
    properties: {
      ATU: {
        type: 'object',
        control: 'register',
        multiple: false,
        allVisibleRequired: true,
        cleanWhenHidden: true,
        properties: {
          region: { keyId: 408, description: 'Область, м. Київ або м. Севастополь' },
          district: { keyId: 410, description: 'Місто або район', sample: sample1 },
          city: { keyId: 411, description: 'Село, селище, район міста', sample: sample1 }
        },
        checkRequired: '(value, step, document, parent) => parent.required',
        checkHidden: '(value, step, document, parent) => parent.hidden'
      },
      street: {
        cleanWhenHidden: true,
        checkRequired: '(value, step, document, parent) => parent.required',
        checkHidden: '(value, step, document, parent) => parent.hidden'
      },
      building: {
        type: 'string',
        description: 'Будинок',
        cleanWhenHidden: true,
        checkValid: checkValid1,
        checkRequired:
          '(value, step, document, parent, propertySchema, parentSchema) => parent.required',
        checkHidden: '(value, step, document, parent) => parent.hidden'
      },
      korpus: {
        type: 'string',
        description: 'Корпус',
        cleanWhenHidden: true,
        checkValid: checkValid1,
        checkHidden: checkHidden1
      },
      isPrivateHouse: {
        type: 'array',
        control: 'checkbox.group',
        width: '50%',
        secondary: true,
        rowDirection: true,
        cleanWhenHidden: true,
        withIndex: false,
        items: [{ id: 'приватний будинок', title: 'приватний будинок' }],
        checkHidden: '(value, step, document, parent) => parent.hidden'
      },
      apt: {
        type: 'string',
        description: 'Номер квартири',
        cleanWhenHidden: true,
        checkValid: checkValid1,
        checkRequired:
          "(value, step, document, parent) => !(parent && parent.isPrivateHouse && parent.isPrivateHouse[0] === 'приватний будинок') && parent.required",
        checkHidden: checkHidden1
      },
      index: {
        type: 'string',
        description: 'Індекс',
        mask: '99999',
        cleanWhenHidden: true,
        sample: sample2,
        checkValid: [
          {
            isValid: '(value, step, document) => value && value.length === 5',
            errorText: 'Має містити 5 цифр'
          }
        ],
        checkHidden: '(value, step, document, parent) => parent.hidden',
        checkRequired: '(value, step, document, parent) => parent.required'
      }
    }
  },
  'defaultSchema.regionFields': {
    type: 'object',
    properties: {
      region: region1,
      district: district1,
      city: city1,
      street: {
        control: 'form.group',
        blockDisplay: false,
        outlined: false,
        hidden: false,
        cleanWhenHidden: true,
        properties: { streetType: streetType1, streetName: streetName1 },
        required: ['streetType', 'streetName']
      },
      building: building1,
      isPrivateHouse: isPrivateHouse1,
      apt: apt1
    }
  },
  'defaultSchemaMulti.regionFields': {
    type: 'object',
    properties: {
      homeRegion: region1,
      homeDistrict: homeDistrict1,
      homeCity: homeCity1,
      homeStreet: {
        control: 'form.group',
        blockDisplay: false,
        outlined: false,
        hidden: false,
        cleanWhenHidden: true,
        properties: { homeStreetType: streetType1, homeStreetName: streetName1 },
        required: ['homeStreetType', 'homeStreetName']
      },
      homeBuilding: homeBuilding1,
      homeIsPrivateHouse: isPrivateHouse1,
      homeApt: homeApt1
    }
  },
  'defaultSchema.recordsTree': {
    type: 'object',
    properties: {
      ATU: ATU1,
      street: {
        type: 'object',
        control: 'register',
        keyId: 450,
        description: 'Назва вулиці',
        filtersType: 'or',
        autocomplete: true,
        autocompleteField: 'name',
        cleanWhenHidden: true,
        markWhenEmpty: true,
        filtersFromSchema: true,
        checkRequired: '() => !false',
        checkHidden:
          '(a, parentValue, c ) =>{ if (false) return true; if(undefined) return false; if(parentValue?.ATU?.district?.atuId && parentValue?.ATU?.propertiesHasOptions?.city === false) return false; if(parentValue?.ATU?.district?.atuId && parentValue?.ATU?.propertiesHasOptions?.city !== false && parentValue?.ATU?.city?.atuId) return false; return true;}',
        allVisibleStreet: undefined,
        isPopup: undefined,
        address: true,
        listenedValuesForRequest: ['step.ATU.region', 'step.ATU.district', 'step.ATU.city'],
        indexedSort: { 'sort[data.name]': 'asc' },
        search:
          "(data) => {\n        const regionId = data.step.ATU?.region?.atuId;\n        const districtId = data.step.ATU?.district?.atuId;\n        const cityId = data.step.ATU?.city?.atuId;\n        return [regionId, districtId, cityId].filter(Boolean).length ? [regionId, districtId, cityId].filter(Boolean) : 'unknown';\n    }"
      },
      building: building1,
      isPrivateHouse: isPrivateHouse1,
      apt: apt1
    }
  },
  'defaultSchemaMulti.recordsTree': {
    type: 'object',
    properties: {
      homeATU: ATU1,
      homeStreet: {
        type: 'object',
        control: 'register',
        keyId: 450,
        description: 'Назва вулиці',
        filtersType: 'or',
        autocomplete: true,
        autocompleteField: 'name',
        cleanWhenHidden: true,
        isPopup: undefined,
        forceInit: true,
        filtersFromSchema: true,
        checkRequired: '() => !false',
        checkHidden:
          '(a, parentValue, c ) =>{ if (false) return true; if(undefined) return false; if(parentValue?.homeATU?.district?.atuId && parentValue?.homeATU?.propertiesHasOptions?.city === false) return false; if(parentValue?.homeATU?.district?.atuId && parentValue?.homeATU?.propertiesHasOptions?.city !== false && parentValue?.homeATU?.city?.atuId) return false; return true;}',
        allVisibleStreet: undefined,
        address: true,
        listenedValuesForRequest: [
          'step.homeATU.region',
          'step.homeATU.district',
          'step.homeATU.city'
        ],
        indexedSort: { 'sort[data.name]': 'asc' },
        search:
          "(data) => {\n        const regionId = data.step.homeATU?.region?.atuId;\n        const districtId = data.step.homeATU?.district?.atuId;\n        const cityId = data.step.homeATU?.city?.atuId;\n        return [regionId, districtId, cityId].filter(Boolean).length ? [regionId, districtId, cityId].filter(Boolean) : 'unknown';\n    }"
      },
      homeBuilding: homeBuilding1,
      homeIsPrivateHouse: isPrivateHouse1,
      homeApt: homeApt1
    }
  },
  'defaultSchema.streetRegister': {
    type: 'object',
    properties: {
      region: region1,
      district: district1,
      city: city1,
      street: {
        type: 'object',
        control: 'register',
        keyId: 412,
        description: 'Назва вулиці',
        filtersType: 'or',
        autocomplete: true,
        autocompleteField: 'name',
        cleanWhenHidden: true,
        markWhenEmpty: true,
        filtersFromSchema: true,
        forceInit: true,
        checkHidden:
          '(a, parentValue, c ) =>{ if (false) return true; if(undefined) return false; if(parentValue?.district?.atuId && parentValue?.city === false) return false; if(parentValue?.district?.atuId && parentValue?.city !== false && parentValue?.city?.atuId) return false; return true;}',
        checkRequired: '() => !false',
        allVisibleStreet: undefined,
        isPopup: undefined,
        address: true,
        listenedValuesForRequest: ['step.region', 'step.district', 'step.city'],
        indexedSort: { 'sort[data.name]': 'asc' },
        search:
          "(data, objectPath) => {\n        const res = objectPath.get(data, 'step');\n        const regionId = res?.region?.atuId;\n        const districtId = res?.district?.atuId;\n        const cityId = res?.city?.atuId;\n        return [regionId, districtId, cityId].filter(Boolean).length ? [regionId, districtId, cityId].filter(Boolean) : 'unknown';\n    }"
      },
      building: building1,
      isPrivateHouse: isPrivateHouse1,
      apt: apt1
    }
  },
  'defaultSchemaMulti.streetRegister': {
    type: 'object',
    properties: {
      homeRegion: region1,
      homeDistrict: homeDistrict1,
      homeCity: homeCity1,
      homeStreet: {
        type: 'object',
        control: 'register',
        keyId: 412,
        description: 'Назва вулиці',
        filtersType: 'or',
        autocomplete: true,
        autocompleteField: 'name',
        cleanWhenHidden: true,
        filtersFromSchema: true,
        isPopup: undefined,
        forceInit: true,
        checkHidden:
          '(a, parentValue, c ) =>{ if (false) return true; if(undefined) return false; if(parentValue?.homeDistrict?.atuId && parentValue?.homeCity === false) return false; if(parentValue?.homeDistrict?.atuId && parentValue?.homeCity !== false && parentValue?.homeCity?.atuId) return false; return true;}',
        checkRequired: '() => !false',
        allVisibleStreet: undefined,
        address: true,
        listenedValuesForRequest: ['step.homeRegion', 'step.homeDistrict', 'step.homeCity'],
        indexedSort: { 'sort[data.name]': 'asc' },
        search:
          "(data, objectPath) => {\n        const res = objectPath.get(data, 'step');\n        const regionId = undefined ? res?.homeRegion?.atuId : data.step.homeRegion?.atuId;\n        const districtId = undefined ? res?.homeDistrict?.atuId : data.step.homeDistrict?.atuId;\n        const cityId = undefined ? res?.homeCity?.atuId: data.step.homeCity?.atuId;\n        return [regionId, districtId, cityId].filter(Boolean).length ? [regionId, districtId, cityId].filter(Boolean) : 'unknown';\n    }"
      },
      homeBuilding: homeBuilding1,
      homeIsPrivateHouse: isPrivateHouse1,
      homeApt: homeApt1
    }
  }
};

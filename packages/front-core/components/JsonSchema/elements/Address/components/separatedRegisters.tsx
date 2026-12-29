import React from 'react';
import { useDispatch } from 'react-redux';
import { useTranslate } from 'react-translate';
import _ from 'lodash/fp';
import objectPath from 'object-path';
import { jsonSchemaInjection } from 'actions/documentTemplate';
import processList from 'services/processList';
import { calcTriggers, defaultSchema } from './schemas/separatedRegister';
import {
  calcTriggersMulti,
  defaultSchemaMulti,
} from './schemas/separatedRegisterMulti';

const insertKey = (
  key: string,
  value: unknown,
  obj: Record<string, unknown>,
  pos: unknown,
) => {
  const keys = Object.keys(obj) || [];

  if ((pos as number) >= keys.length) {
    obj[key] = value;
    return obj;
  }

  const mappedObject: Record<string, unknown> = {};

  keys.forEach((el, i) => {
    if (keys[i - 1] === pos) {
      mappedObject[key] = value;
    }

    mappedObject[el] = obj[el];

    if (keys[i] === pos && i === keys.length - 1) {
      mappedObject[key] = value;
    }
  });

  return mappedObject;
};

// A copy of `target` with `value` at `keys`; everything beside that path is shared
const setIn = <T,>(target: T, keys: string[], value: unknown): T => {
  if (!keys.length) return value as T;

  const [key, ...rest] = keys;
  const copy = (Array.isArray(target) ? [...target] : { ...target }) as Record<string, unknown>;
  copy[key] = setIn(copy[key], rest, value);
  return copy as T;
};

// `source` run with `args` the way `evaluate` runs it; `onError` if it throws or
// does not parse, so that it cannot break the text it is put into
const callSource = (source: unknown, args: string, onError = false) => {
  if (!source) return 'false';

  const declaration = `var value = ${source}
;`;
  try {
    new Function(declaration); // only parses
  } catch {
    return String(onError);
  }

  return `(function () { try { ${declaration} return typeof value === 'function' ? value.apply(null, arguments) : value; } catch (e) { return ${onError}; } })(${args})`;
};

interface Conditions {
  hidden?: unknown;
  checkHidden?: unknown;
  checkRequired?: unknown;
  checkValid?: string | Array<{ isValid: string; errorText: string }>;
  properties?: Record<string, Conditions>;
}

// Whether `hidden` and `checkHidden` hide, as `checkIsHidden` reads them: a
// boolean or text `hidden` decides alone
const getCondition = ({ hidden, checkHidden }: Conditions, stepName: string) => {
  if (typeof hidden === 'boolean') return String(hidden);

  return hidden
    ? `${callSource(hidden, 'data, value, parentValue, userInfo')} === true`
    : `${callSource(checkHidden, `value, data?.[${JSON.stringify(stepName)}], data, parentValue, userInfo`)} === true`;
};

// All rows of an array share the fields in the template. So these find out in
// their own row whether the address is hidden: a field there is then hidden,
// not required and not validated, and otherwise keeps its own conditions
const addRowConditions = (
  fields: Record<string, Conditions>,
  address: Conditions,
  stepName: string,
  name: string,
) => {
  const rowHidden = `(function (value) { return ${getCondition(address, stepName)}; }).call(null, parentValue?.[${JSON.stringify(name)}])`;

  // A field that `required` of a group lists is validated even when it is empty
  const skipHidden = (isValid: string) =>
    `(value, stepData, data, parentValue, userInfo) => ${rowHidden} || ${callSource(isValid, 'value, stepData, data, parentValue', true)}`;

  const addValidation = (field: Conditions) => {
    if (typeof field.checkRequired === 'string') {
      field.checkRequired = `(value, stepData, data, parentValue, userInfo) => !${rowHidden} && ${callSource(
        field.checkRequired,
        'value, stepData, data, parentValue',
      )}`;
    }
    if (typeof field.checkValid === 'string') {
      field.checkValid = skipHidden(field.checkValid);
    } else if (Array.isArray(field.checkValid)) {
      field.checkValid = field.checkValid.map((check) => ({ ...check, isValid: skipHidden(check.isValid) }));
    }
    Object.values(field.properties || {}).forEach(addValidation);
  };

  Object.values(fields).forEach((field) => {
    // The fields inside a group are hidden with it
    if (field.hidden !== true) {
      field.hidden = `(data, value, parentValue, userInfo) => ${rowHidden} || ${getCondition(field, stepName)}`;
    }
    addValidation(field);
  });
};

// Fields of the template that replaced a field of the address, being defined
// after it. Every further run of the effect has to leave them in place.
const ownFields = new WeakSet<object>();

interface SeparatedRegisterProps {
  template: Record<string, unknown> & {
    jsonSchema: {
      properties: Record<string, { properties: Record<string, unknown> }>;
      calcTriggers?: Array<{ source: string; target: string | string[]; calculate: string }>;
    };
  };
  stepName: string;
  schema: Record<string, unknown> & { inject?: Array<{ position: string; control: Record<string, unknown> }> | null };
  withNamedObjects?: boolean;
  allVisibleStreet?: boolean;
  recordsTree?: boolean;
  hidden?: boolean;
  cleanWhenHidden?: boolean;
  rootDocument: { data: Record<string, unknown> };
  actions: { setValues: (data: unknown) => Promise<unknown> };
  path: Array<string | number>;
  name: string;
  multiAddress?: boolean;
  indexHidden?: unknown;
  isPopup?: boolean;
}

const SeparatedRegister = ({
  template,
  stepName,
  schema,
  withNamedObjects,
  allVisibleStreet,
  recordsTree = false,
  hidden = false,
  cleanWhenHidden = false,
  rootDocument = { data: {} },
  actions,
  path = [],
  name,
  multiAddress,
  indexHidden,
  isPopup,
}: SeparatedRegisterProps) => {
  const { inject = null } = schema;
  const dispatch = useDispatch();
  // Not an effect dependency: a language change reloads the page
  const t = useTranslate('Address');

  React.useEffect(() => {
    try {
      const isArray = path.some((el) => typeof el === 'number');
      // A copy, as the effect runs again with the same path
      const newStep = ([] as Array<string | number>).concat(stepName, path.slice(0, -1)).join('.');
      const { checkHidden, hidden: staticHidden, checkRequired } = schema as Conditions;
      const hiddenByRow = isArray && typeof staticHidden !== 'boolean' && !!(staticHidden || checkHidden);
      // In an array a generated `hidden: false` would win over the condition the
      // form sets for the field. With `hiddenByRow` the conditions of the address
      // are added after the merge
      const fieldsHidden = isArray && staticHidden !== true ? undefined : hidden;
      const hiddenFunction = hiddenByRow ? undefined : checkHidden;
      const schemaEvaluated = multiAddress
        ? defaultSchemaMulti({
            stepName: newStep,
            withNamedObjects,
            allVisibleStreet,
            recordsTree,
            hidden: fieldsHidden,
            isArray,
            isPopup,
            addressName: name,
            indexHidden,
            hiddenFunction,
            requiredFunction: checkRequired,
          }, t)
        : defaultSchema({
            stepName: newStep,
            withNamedObjects,
            allVisibleStreet,
            recordsTree,
            hidden: fieldsHidden,
            isArray,
            isPopup,
            indexHidden,
            hiddenFunction,
            requiredFunction: checkRequired,
          }, t);

      const evaluatedCalcTriggers = multiAddress
        ? calcTriggersMulti({
            stepName: newStep,
            hidden,
            isArray,
            addressName: name,
            isPopup,
          })
        : calcTriggers({
            stepName: newStep,
            hidden,
            isArray,
            isPopup,
          });

      const customMerge = (objValue: unknown, _srcValue: unknown, key: string) => {
        if (['cleanWhenHidden', 'hidden'].includes(key)) {
          return objValue;
        }
        return undefined;
      };

      const mergedSchema = _.mergeWith(customMerge, schemaEvaluated, schema) as {
        properties?: Record<string, { properties?: Record<string, unknown> }>;
      };

      if (hiddenByRow) {
        addRowConditions(
          (mergedSchema.properties || {}) as Record<string, Conditions>,
          schema as Conditions,
          stepName,
          name,
        );
      }

      if (inject) {
        inject.forEach((element) => {
          const { position, control } = element;
          Object.keys(control).forEach((key) => {
            const group = position.split('.')[0];
            const groupIndex = position.split('.')[1];
            const source = !groupIndex
              ? mergedSchema
              : mergedSchema?.properties?.[group];
            const injectedSchema = insertKey(
              key,
              control[key],
              (source as { properties?: Record<string, unknown> })?.properties as Record<string, unknown>,
              groupIndex || group,
            );
            objectPath.set(source as Record<string, unknown>, 'properties', injectedSchema);
          });
        });
      }

      const stepProperties =
        template.jsonSchema.properties[stepName].properties;

      const findPath = (
        obj: Record<string, unknown>,
        targetName: string,
        path: string[] = [],
      ): string[] | null => {
        if (obj && (obj[targetName] as { control?: string })?.control === 'address') {
          return path;
        }

        for (const key in obj) {
          if (
            Object.prototype.hasOwnProperty.call(obj, key) &&
            typeof obj[key] === 'object'
          ) {
            const result = findPath(obj[key] as Record<string, unknown>, targetName, [...path, key]);
            if (result) {
              return result;
            }
          }
        }
        return null;
      };

      const pathAddress = findPath(stepProperties, name);

      // The template in the store is never changed in place: the form rebuilds
      // its schema only for new objects. Several addresses of a step that start
      // from the same template add their fields one after another.
      let nextTemplate = template;

      if (pathAddress) {
        let targetObject: Record<string, unknown> = stepProperties;
        for (const key of pathAddress) {
          targetObject = targetObject[key] as Record<string, unknown>;
        }

        const addressFields = Object.fromEntries(
          Object.entries(mergedSchema?.properties || {}).filter(
            ([key]) => !ownFields.has(targetObject[key] as object),
          ),
        );
        const keys = Object.keys(targetObject);
        keys.slice(keys.indexOf(name) + 1).forEach((key) => {
          if (key in addressFields) ownFields.add(targetObject[key] as object);
        });

        const stepObjectWithAddress = Object.entries(targetObject).reduce(
          (acc: Record<string, unknown>, [key, value]) => {
            if ((value as { control?: string })?.control === 'address' && key === name) {
              return {
                ...acc,
                ...addressFields,
                [key]: value,
              };
            }
            return {
              ...acc,
              [key]: value,
            };
          },
          {},
        );

        // An unconditional update would never end: each one gives new props
        if (!_.equals(targetObject, stepObjectWithAddress)) {
          nextTemplate = setIn(
            nextTemplate,
            ['jsonSchema', 'properties', stepName, 'properties', ...pathAddress],
            stepObjectWithAddress,
          );
        }
      }

      const existingCalcTriggers = template.jsonSchema.calcTriggers || [];
      const calcTriggersWithAddress = [...existingCalcTriggers];

      evaluatedCalcTriggers.forEach((newTrigger) => {
        const existingIndex = calcTriggersWithAddress.findIndex(
          (existingTrigger) =>
            existingTrigger.source === newTrigger.source &&
            _.equals(existingTrigger.target, newTrigger.target),
        );

        if (existingIndex === -1) {
          calcTriggersWithAddress.push(newTrigger);
        } else if (calcTriggersWithAddress[existingIndex].calculate !== newTrigger.calculate) {
          calcTriggersWithAddress[existingIndex] = newTrigger;
        }
      });

      if (!_.equals(existingCalcTriggers, calcTriggersWithAddress)) {
        nextTemplate = setIn(nextTemplate, ['jsonSchema', 'calcTriggers'], calcTriggersWithAddress);
      }

      if (nextTemplate !== template) {
        jsonSchemaInjection(nextTemplate)(dispatch);
      }
    } catch (e) {
      console.log('address init error', e);
    }
  }, [
    dispatch,
    template,
    stepName,
    schema,
    withNamedObjects,
    inject,
    recordsTree,
    hidden,
    name,
  ]);

  React.useEffect(() => {
    if (cleanWhenHidden && hidden) {
      const fieldToDelete = [
        'region',
        'district',
        'city',
        'street',
        'building',
        'isPrivateHouse',
        'apt',
      ];

      const fieldsAreInObject = fieldToDelete.some((field) => {
        return objectPath.has(rootDocument.data, `${stepName}.${field}`);
      });

      if (fieldsAreInObject) {
        const newData = _.cloneDeep(rootDocument);

        fieldToDelete.forEach((field) => {
          objectPath.del(newData.data, `${stepName}.${field}`);
        });

        processList.hasOrSet(path.join('-'), () => {
          actions.setValues(newData.data);
        });
      }
    }
  }, [cleanWhenHidden, hidden, stepName, rootDocument, actions, path]);

  return null;
};

export default SeparatedRegister;

import _ from 'lodash';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { Sandbox } from '@liquio/back-core';

import PropByPath from '../../lib/prop_by_path';
import { JSONPath } from '../../lib/jsonpath';
import { DocumentHandler } from '../../lib/document_handler';
import { Keywords } from './keywords';
import { ValidatorError } from './validator_error';
import { Paths } from './paths';
import { CalcTriggersValidator } from './calc_triggers_validator';
import { getLog } from '../../lib/context';
import { stripLegacySchemaId } from './legacy_schema_id';
import { AddressPath, createAddressFieldReader, getAddressPath } from './address_fields';

/** Written property with the schema path of its data path. */
interface WrittenProperty {
  path: string;
  value: unknown;
  jsonSchemaPath: string;
}

/** Readonly rules of the written paths. */
interface ReadonlyRules {
  getSchemas: (path: string) => unknown[];
  isReadonly: (path: string, jsonSchemaPath: string) => boolean;
  isCheckReadonly: (property: WrittenProperty) => boolean;
}

// Constants.
// const CONTROL_PAYMENT_NAME = 'payment';
const INIT_DATA_PROP = 'initData'; // Data for system task.

/**
 * Document validator service.
 @typedef {import('../../entities/document').DocumentEntity} DocumentEntity
 */
export class DocumentValidatorService {
  ajv: any;
  calcTriggersValidator: CalcTriggersValidator;
  externalFunctions: any;
  jsonSchema: any;
  sandbox: any;
  userInfo: any;
  validation: any;

  /**
   * Schema validator constructor.
   * @param {object} jsonSchema JSON schema.
   * @param {object} externalFunctions External functions.
   */
  constructor(jsonSchema, externalFunctions, userInfo) {
    // Init AJV.
    this.ajv = new Ajv({ logger: false, strict: false });
    addFormats(this.ajv, { mode: 'fast' });
    this.jsonSchema = jsonSchema;
    this.userInfo = userInfo;
    this.externalFunctions = externalFunctions;
    this.validation = this.ajv.compile(stripLegacySchemaId(this.jsonSchema));
    this.sandbox = Sandbox.getInstance();
    this.calcTriggersValidator = new CalcTriggersValidator(jsonSchema, userInfo);
  }

  /**
   * Check.
   * @param {object} objectToCheck Object to check.
   * @param {boolean} includesUnexpectedErrors Includes unexpected errors.
   * @returns {Promise<ValidatorError[]>} Validator errors list promise.
   */
  async check(objectToCheck, includesUnexpectedErrors) {
    // Check is valid.
    this.validation(objectToCheck);

    // Check custom keywords.
    const keywordsErrors = await this.checkKeywords(objectToCheck);

    // Check readOnly calcTriggers were not tampered with.
    const calcTriggersErrors = await this.calcTriggersValidator.check(objectToCheck);

    // Check standard AJV errors.
    const ajvErrors = this.validation.errors || [];

    // Check unexpected errors.
    const unexpectedErrors = includesUnexpectedErrors ? this.checkUnexpectedErrors(objectToCheck) : [];

    // Return all errors array.
    const errors = [...ajvErrors.map((v) => new ValidatorError(v)), ...keywordsErrors, ...calcTriggersErrors, ...unexpectedErrors];

    // Remove validation of hidden fields.
    const errorsWithoutHiddenFields = errors
      .filter((v) => !this.isHiddenField(v, objectToCheck))
      .filter((v) => !this.isCleanedWhenHiddenField(v, objectToCheck))
      .map(({ isFinalPath: _isFinalPath, ...error }) => error);

    // Return errors without hidden fields.
    return errorsWithoutHiddenFields;
  }

  /**
   * Is hidden field.
   * @param {ValidatorError} error Error.
   * @returns {boolean} Is hidden field indicator.
   */
  isHiddenField(error, objectToCheck) {
    // Define params.
    const { dataPath, validationParam, isFinalPath } = error;

    // Check needed values not defined.
    if (!dataPath || !validationParam) {
      return false;
    }

    // Define value schema.
    let valuePath;

    // Check that validationParam is not regexp.
    if (/\^|\$|\[|]|{|}|-/.test(validationParam) || isFinalPath) {
      valuePath = dataPath;
    } else {
      valuePath = `${dataPath}.${validationParam}`;
    }

    // Check properties hidden.
    const pathItems = valuePath.split('.');

    for (let p = 0; p < pathItems.length; p++) {
      const propertyValuePath = p ? valuePath.split('.').slice(0, -p).join('.') : valuePath;

      const propertySchemaPathTemplate = `$..${propertyValuePath
        .replace(/\[\w+\]/g, '.')
        .replace(/\.\./g, '.')
        .replace(/\.$/g, '')
        .replace(/\./g, '..')}`;
      const [propertyValueSchema] = JSONPath({ path: propertySchemaPathTemplate, json: this.jsonSchema });

      if (
        typeof propertyValueSchema === 'object' &&
        propertyValueSchema !== null &&
        this.checkHidden({
          objectToCheck,
          valuePath: propertyValuePath,
          hidden: propertyValueSchema.hidden,
        })
      ) {
        return true;
      }
    }

    // Return `false` in other cases.
    return false;
  }

  checkHidden({ objectToCheck, valuePath, hidden }) {
    if (!hidden) {
      return false;
    }

    if (typeof hidden === 'boolean') {
      return hidden;
    }

    if (typeof hidden === 'string') {
      const pathItems = valuePath.split('.');
      const parentPath = pathItems.slice(0, pathItems.length - 1).join('.');
      const value = PropByPath.get(objectToCheck, valuePath);
      const parentValue = PropByPath.get(objectToCheck, parentPath);
      return this.sandbox.evalWithArgs(hidden, [objectToCheck, value, parentValue, this.userInfo], {
        meta: { fn: 'DocumentValidatorService.checkHidden', valuePath },
      });
    }

    return false;
  }

  /**
   * Is cleaned hidden field.
   * @param {ValidatorError} error Error.
   * @returns {boolean} Is hidden field indicator.
   */
  isCleanedWhenHiddenField(error, objectToCheck) {
    // Define params.
    const { dataPath, isFinalPath, cleanWhenHidden } = error;
    // Check needed values not defined.
    if (!dataPath || !isFinalPath || !cleanWhenHidden) {
      return false;
    }

    // Define value schema.
    const valuePath = dataPath;

    // Check properties hidden.
    const pathItems = valuePath.split('.');

    for (let p = 0; p < pathItems.length; p++) {
      const propertyValuePath = p ? valuePath.split('.').slice(0, -p).join('.') : valuePath;

      const propertySchemaPathTemplate = `$..${propertyValuePath
        .replace(/\[\w+\]/g, '.')
        .replace(/\.\./g, '.')
        .replace(/\.$/g, '')
        .replace(/\./g, '..')}`;
      const [propertyValueSchema] = JSONPath({ path: propertySchemaPathTemplate, json: this.jsonSchema });

      if (
        typeof propertyValueSchema === 'object' &&
        propertyValueSchema !== null &&
        this.checkCleanedWhenHidden({
          objectToCheck,
          valuePath: propertyValuePath,
          checkHidden: propertyValueSchema.checkHidden,
        })
      ) {
        return true;
      }
    }

    // Return `false` in other cases.
    return false;
  }

  checkCleanedWhenHidden({ objectToCheck, valuePath, checkHidden }) {
    if (!checkHidden) {
      return false;
    }

    if (typeof checkHidden === 'boolean') {
      return checkHidden;
    }

    if (typeof checkHidden === 'string') {
      const pathItems = valuePath.split('.');
      const parentPath = pathItems.slice(0, pathItems.length - 1).join('.');
      const value = PropByPath.get(objectToCheck, valuePath);
      const parentValue = PropByPath.get(objectToCheck, parentPath);
      return this.sandbox.evalWithArgs(checkHidden, [value, parentValue, this.userInfo], {
        meta: { fn: 'DocumentValidatorService.checkCleanedHidden', valuePath },
      });
    }

    return false;
  }

  /**
   * Check keywords.
   * @private
   * @param {object} objectToCheck Object to check.
   * @returns {{dataPath, validationParam, message}[]}
   */
  async checkKeywords(objectToCheck) {
    // Errors container.
    const errors = [];

    // Check properties.
    const checkProperty = async (path, currentElementValue, objectToCheck, currentElementDescription, errors) => {
      // Check keywords.
      try {
        const [page] = path.split('.');
        const currentPageValue = PropByPath.get(objectToCheck, page);
        const currentElementKeywordErrors = await Keywords.check(
          currentElementValue,
          currentElementDescription,
          currentPageValue,
          objectToCheck,
          this.externalFunctions,
        );
        const currentElementKeywordFormattedErrors = currentElementKeywordErrors.map((message) => ({
          dataPath: path,
          control: currentElementDescription?.control,
          validationParam: currentElementValue,
          cleanWhenHidden: currentElementDescription?.cleanWhenHidden || false,
          isFinalPath: true,
          message,
        }));
        errors.push(...currentElementKeywordFormattedErrors);
      } catch (error) {
        getLog().save('json-schema-validation-exception', error.message, 'warn');
      }
    };

    // Handle all child properties.
    const childProperties = DocumentHandler.getSchemaChildProperties(this.jsonSchema);
    for (const childProperty of childProperties) {
      // Define current element value.
      const currentElementValue = PropByPath.get(objectToCheck, childProperty.path);
      await checkProperty(childProperty.path, currentElementValue, objectToCheck, childProperty.schemaObject, errors);
    }

    // Return collected errors.
    return errors;
  }

  /**
   * Remove readonly params if need.
   * @param {{path, value}[]} properties Properties to check and remove readonly params.
   * @param {DocumentEntity.data} documentDataObject
   * @param {boolean} isFromSystemTask.
   * @param {string[]} [triggerPath] Paths of readOnly calcTrigger targets (or paths under them) legitimately recalculated and saved by this request.
   * @returns {{path, value}[]} Properties without readonly params.
   */
  async removeReadonlyParams(properties, documentDataObject, isFromSystemTask, triggerPath: string[] = []) {
    // Append JSON schema paths.
    const propertiesWithJsonSchemaPaths = properties.map((property) => ({
      path: property.path,
      value: property.value,
      jsonSchemaPath: Paths.getJsonSchemaPath(property.path),
    }));

    // Paths freed from the readonly check as recalculated calcTrigger targets. A path listed in
    // `triggerPath` only bypasses the readonly check when it is an actual calcTrigger target (or a
    // path under one) - otherwise the client could free any readOnly field by naming it.
    const triggerTargetPaths = new Set(
      propertiesWithJsonSchemaPaths
        .map((property) => property.path)
        .filter((path) => triggerPath.includes(path) && this.isCalcTriggerTargetPath(path)),
    );

    const { getSchemas, isReadonly, isCheckReadonly } = this.createReadonlyRules(
      documentDataObject,
      new Set(properties.map((property) => property.path)),
    );

    // Return with removed readonly params.
    const propertiesWithoutReadonlyParams = propertiesWithJsonSchemaPaths
      // Filter changed to save every property that can be automatically defined.
      .filter((property) => triggerTargetPaths.has(property.path) || !isReadonly(property.path, property.jsonSchemaPath))
      .filter((property) => !isCheckReadonly(property))
      .filter((property) => {
        if (!getSchemas(property.path).every((jsonSchema) => this.isWriteAllowedByControls(jsonSchema, property, documentDataObject))) {
          return false;
        }

        // Check all included properties of value to set if it is payment control.
        if (typeof property.value === 'object' && property.value !== null) {
          for (const valueToSetKey in property.value) {
            const controlPath = `.${property.jsonSchemaPath}.properties.${valueToSetKey}.control`;
            const isProtected = getSchemas(`${property.path}.${valueToSetKey}`).some((jsonSchema) =>
              ['payment', 'verifiedUserInfo', 'externalReaderCheck'].includes(PropByPath.get(jsonSchema, controlPath)),
            );
            if (isProtected) {
              return false;
            }
          }
        }

        if (!isFromSystemTask && property.path.includes(INIT_DATA_PROP)) {
          return false;
        }

        return true;
      });

    // Match properties with inner already defined readonly params.
    const matchedPropertiesWithoutReadonlyParams = propertiesWithoutReadonlyParams.map((v) => {
      // If without inner fields, except Arrays.
      if (typeof v.value !== 'object' || v.value === null || Array.isArray(v.value)) return v;

      // A recalculated calcTrigger target is saved as sent: its inner fields sit under the
      // readOnly target itself, so merging would replace them with the previous (possibly empty) value.
      if (triggerTargetPaths.has(v.path)) return v;

      // If with inner fields.
      const mergedValue = {};
      for (const innerKey in v.value) {
        // Check if inner field readonly.
        const innerJsonSchemaPath = `${v.jsonSchemaPath}.properties.${innerKey}`;
        const propertiesWithJsonSchemaPaths = {
          path: `${v.path}.${innerKey}`,
          value: PropByPath.get(documentDataObject, `${v.path}.${innerKey}`),
          jsonSchemaPath: innerJsonSchemaPath,
        };
        const isInnerReadonly = isReadonly(propertiesWithJsonSchemaPaths.path, innerJsonSchemaPath) || isCheckReadonly(propertiesWithJsonSchemaPaths);
        if (isInnerReadonly) {
          const innerPath = `${v.path}.${innerKey}`;
          const innerPreviousValue = PropByPath.get(documentDataObject, innerPath);
          mergedValue[innerKey] = innerPreviousValue;
          continue;
        }

        // Save as is in other cases.
        mergedValue[innerKey] = v.value[innerKey];
      }
      return { ...v, value: mergedValue };
    });

    // Normalize properties and return.
    const normalizedProperties = matchedPropertiesWithoutReadonlyParams.map((property) => ({ path: property.path, value: property.value }));
    return normalizedProperties;
  }

  /**
   * Readonly rules of the written paths, for one call. A field written because of an `address` control is
   * checked as if the template defined it at that place, and also follows the readonly rules of the control.
   * @private
   * @param {object} documentDataObject Document data object.
   * @param {Set<string>} writtenPaths Paths of the request.
   */
  private createReadonlyRules(documentDataObject: unknown, writtenPaths: Set<string>): ReadonlyRules {
    const readAddressField = createAddressFieldReader();
    const controlCheckResults = new Map<string, boolean>();
    // Each written path is asked about by several rules; only address paths are worth keeping. Keys of a written value
    // are not kept: one value may hold millions of them.
    const addressPaths = new Map<string, AddressPath>();
    const resolve = (path: string): AddressPath | undefined => {
      const addressPath = addressPaths.get(path) ?? getAddressPath(this.jsonSchema, path, readAddressField);
      if (addressPath && writtenPaths.has(path)) {
        addressPaths.set(path, addressPath);
      }
      return addressPath;
    };
    const getSchemas = (path: string): unknown[] => resolve(path)?.schemas ?? [this.jsonSchema];

    // `checkReadonly` of the control sees what that of a parent sees, so it has one result per call.
    // The control is passed as it is: its name may be one that a path lookup refuses.
    const isControlCheckReadonly = ({ path, node }: AddressPath['controls'][number]): boolean => {
      if (!node.checkReadonly && !node.checkReadOnly) {
        return false;
      }
      if (!controlCheckResults.has(path)) {
        const property = { path, value: PropByPath.get(documentDataObject, path), jsonSchemaPath: 'control' };
        controlCheckResults.set(path, Boolean(this.isCurrentOrParentControlsCheckReadonlyTrue({ control: node }, property, documentDataObject)));
      }
      return controlCheckResults.get(path);
    };

    const isReadonly = (path: string, jsonSchemaPath: string): boolean => {
      const addressPath = resolve(path);
      if (!addressPath) {
        return this.isCurrentOrParentControlsReadonly(this.jsonSchema, jsonSchemaPath);
      }
      return (
        addressPath.controls.some(({ node }) => node.readonly === true || node.readOnly === true) ||
        addressPath.schemas.some((jsonSchema) => this.isCurrentOrParentControlsReadonly(jsonSchema, jsonSchemaPath))
      );
    };

    const isCheckReadonly = (property: WrittenProperty): boolean => {
      const addressPath = resolve(property.path);
      if (!addressPath) {
        return Boolean(this.isCurrentOrParentControlsCheckReadonlyTrue(this.jsonSchema, property, documentDataObject));
      }
      return (
        addressPath.controls.some(isControlCheckReadonly) ||
        addressPath.schemas.some((jsonSchema) => this.isCurrentOrParentControlsCheckReadonlyTrue(jsonSchema, property, documentDataObject))
      );
    };

    return { getSchemas, isReadonly, isCheckReadonly };
  }

  /**
   * Whether no control on the path of the property forbids to write it.
   * @private
   * @param {object} jsonSchema JSON schema.
   * @param {object} property Property.
   * @param {object} documentDataObject Document data object.
   * @returns {boolean} Is write allowed indicator.
   */
  private isWriteAllowedByControls(jsonSchema: unknown, property: WrittenProperty, documentDataObject: unknown): boolean {
    const jsonSchemaParts = property.jsonSchemaPath.split('.'); // ['properties', 'payment', 'verifiedUserInfo', 'externalReaderCheck', 'properties', 'calculated', 'properties', 'price']
    let currentJsonSchemaPath = '';
    for (const jsonSchemaPartsItem of jsonSchemaParts) {
      // Prepare current JSON schema.
      currentJsonSchemaPath += `.${jsonSchemaPartsItem}`;
      const currentJsonSchemaItem = PropByPath.get(jsonSchema, currentJsonSchemaPath);
      const currentControl = PropByPath.get(jsonSchema, `${currentJsonSchemaPath}.control`);

      // Check if it is payment control.
      if (currentControl === 'payment' || (typeof currentControl === 'string' && currentControl.startsWith('payment.'))) {
        return false;
      }

      // Check if it is verifiedUserInfo control.
      if (currentControl === 'verifiedUserInfo') {
        const parentPropertyPath = property.path.slice(0, property.path.indexOf(jsonSchemaPartsItem) + jsonSchemaPartsItem.length);

        // Check if it is parent property path.
        if (parentPropertyPath === property.path) {
          return false;
        }

        const fields = PropByPath.get(jsonSchema, `${currentJsonSchemaPath}.fields`);
        const data = PropByPath.get(documentDataObject, parentPropertyPath);

        const [currentField] = property.path.slice(parentPropertyPath.length + 1).split('.') || [];
        if (Array.isArray(fields)) {
          if (currentField === 'verified') {
            return false;
          }

          if (currentField && fields.includes(currentField) && data?.verified?.[currentField]) {
            return false;
          }
        }
      }

      // Check if it is externalReaderCheck control.
      if (currentControl === 'externalReaderCheck') {
        return false;
      }

      // Check if External Reader value.
      if (typeof currentJsonSchemaItem?.value === 'string' && currentJsonSchemaItem.value.startsWith('external-reader.')) {
        return false;
      }
    }

    return true;
  }

  /**
   * Check previous values.
   * @param {{path, value, previousValue}[]} properties Properties to check and remove readonly params.
   * @param {object} documentData Document data.
   * @returns {{incorrectValues: {path, value, previousValue, realPreviousValue}[]}} Previous values differentiation.
   */
  checkPreviousValues(properties, documentData) {
    const propertiesWithRealPreviousValues = properties.map((property) => ({
      ...property,
      realPreviousValue: PropByPath.get(documentData, property.path),
    }));
    const incorrectValues = propertiesWithRealPreviousValues
      .filter((property) => typeof property.previousValue !== 'undefined')
      .filter((property) => typeof property.realPreviousValue !== 'undefined')
      .filter((property) => `${property.previousValue}` !== `${property.realPreviousValue}`);
    return { incorrectValues };
  }

  /**
   * Check unexpected errors.
   * @param {object} objectToCheck Object to check.
   */
  checkUnexpectedErrors(objectToCheck) {
    // Errors container.
    let errors = [];

    // Check attachments placeholders.
    const attachmentsPlaceholdersArray = JSONPath('$..[?(@.isAttachmentPlaceholder === true)]', objectToCheck);
    if (attachmentsPlaceholdersArray.length > 0) {
      const message = 'Document contains unexpectedly stopped attachment loading process.';
      const validationParam = null;
      const attachmentsPlaceholdersErrors = attachmentsPlaceholdersArray.map((v) => ({
        dataPath: v.data && v.data.dataPath,
        validationParam,
        message,
        isUnexpected: true,
      }));
      errors = [...errors, ...attachmentsPlaceholdersErrors];
    }

    // Return errors.
    return errors;
  }

  /**
   * Is path a genuine `calcTriggers[].target` of this schema, or a path under one, accounting for
   * `${index}` array-item placeholders (e.g. target `resultArray.${index}.result` matches paths
   * `resultArray.0.result` and `resultArray.0.result.name`). Used to keep `triggerPath` from
   * freeing arbitrary readOnly fields.
   * @param {string} path Document data path.
   * @returns {boolean} Is a genuine calcTrigger target path indicator.
   */
  isCalcTriggerTargetPath(path: string): boolean {
    const calcTriggers = this.jsonSchema?.calcTriggers || [];
    // `action`-based or `calculate`-less triggers can never be recomputed/verified by
    // `CalcTriggersValidator` (see its docstring) - granting the readOnly bypass for them would
    // free the field with no verification possible even in principle, so they don't qualify.
    return calcTriggers.some(
      (trigger) =>
        typeof trigger.target === 'string' && trigger.calculate && !trigger.action && Paths.matchesTemplateOrDescendant(trigger.target, path),
    );
  }

  /**
   * Check readOnly calcTriggers weren't tampered with, without running the full AJV/keywords check.
   * Only triggers with `validate: true` are checked - see `CalcTriggersValidator`.
   * @param {object} objectToCheck Object to check.
   * @param {string[]} [targetPaths] When given, only recompute triggers whose `target` is one of
   * these paths - skips the rest entirely instead of computing and discarding their result.
   * @param {string[]} [descendantPaths] Paths that also select a trigger when they are its target or
   * a path under it.
   * @returns {Promise<{dataPath, validationParam, message}[]>} CalcTriggers errors promise.
   */
  async checkCalcTriggers(objectToCheck, targetPaths?: string[], descendantPaths: string[] = []) {
    return this.calcTriggersValidator.check(objectToCheck, targetPaths, descendantPaths);
  }

  /**
   * Is current or parent controls readonly.
   * @param {object} jsonSchema JSON schema.
   * @param {string} path Control path.
   * @returns {boolean} Is current or parent controls readonly indicator.
   */
  isCurrentOrParentControlsReadonly(jsonSchema, path) {
    // Define controls list.
    const controls = this.getCurrentAndParentControls(jsonSchema, path);

    // Check some control is readonly.
    return controls.some((v) => v && (v.readonly === true || v.readOnly === true));
  }

  /**
   * Get current and parent controls.
   * @param {object} jsonSchema JSON schema.
   * @param {string} path Control path.
   * @returns {any[]} Current and parent controls array.
   */
  getCurrentAndParentControls(jsonSchema, path) {
    // Controls container.
    const controls = [];

    // Define controls.
    const pathItems = path.split('.');
    for (let i = 1; i <= pathItems.length; i++) {
      const pathItemsSlice = pathItems.slice(0, i);
      const pathSlice = pathItemsSlice.join('.');
      const control = _.get(jsonSchema, pathSlice);

      // // Handle current item child element, if it is Object.
      // if (control instanceof Object) {
      //   Object.keys(control).forEach(v => controls.push(control[v]));
      // }

      controls.push(control);
    }

    // Return defined controls.
    return controls;
  }

  /**
   * Is current or parent controls readonly.
   * @param {object} jsonSchema JSON schema.
   * @param {object} property Property.
   * @param {object} documentDataObject Document data object.
   * @returns {boolean} Is current or parent controls have checkReadonly option and it returns true.
   */
  isCurrentOrParentControlsCheckReadonlyTrue(jsonSchema, property, documentDataObject) {
    const controlSchema = PropByPath.get(jsonSchema, property.jsonSchemaPath);
    const controlSchemaCheckReadonly = controlSchema?.checkReadonly ?? controlSchema?.checkReadOnly;
    if (controlSchemaCheckReadonly) {
      const propertyData = property.value;
      const [stepName] = property.path.split('.');
      const currentPageValue = PropByPath.get(documentDataObject, stepName);
      return this.sandbox.evalWithArgs(controlSchemaCheckReadonly, [propertyData, currentPageValue, documentDataObject], {
        checkArrow: true,
        meta: { fn: 'DocumentValidatorService.isCurrentOrParentControlsCheckReadonlyTrue', property },
      });
    }

    const jsonSchemaParts = property.jsonSchemaPath.split('.');
    let currentJsonSchemaPath = '';

    for (const jsonSchemaPartsItem of jsonSchemaParts) {
      currentJsonSchemaPath += `.${jsonSchemaPartsItem}`;
      const currentJsonSchemaItem = PropByPath.get(jsonSchema, currentJsonSchemaPath);
      const currentItemCheckReadonly = currentJsonSchemaItem?.checkReadonly ?? currentJsonSchemaItem?.checkReadOnly;
      if (!currentItemCheckReadonly) continue;
      const currentDoumentPath = currentJsonSchemaPath
        .split('.')
        .filter((e) => e !== 'properties')
        .join('.');
      const propertyData = PropByPath.get(documentDataObject, currentDoumentPath);
      const [, stepName] = currentDoumentPath.split('.');
      const currentPageValue = PropByPath.get(documentDataObject, stepName);
      return this.sandbox.evalWithArgs(currentItemCheckReadonly, [propertyData, currentPageValue, documentDataObject], {
        checkArrow: true,
        meta: { fn: 'DocumentValidatorService.isCurrentOrParentControlsCheckReadonlyTrue', property },
      });
    }
  }
}

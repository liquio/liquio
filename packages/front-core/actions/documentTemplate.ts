// For apps without an `actions/documentTemplate` of their own (admin-front).
// cabinet-front's module takes priority over this one.
type Dispatch = (action: unknown) => unknown;

export const jsonSchemaInjection = (payload: unknown) => (dispatch: Dispatch) =>
  dispatch({
    type: 'LOAD_DOCUMENT_TEMPLATE_SUCCESS',
    payload
  });

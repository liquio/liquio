import React from 'react';
import { translate } from 'react-translate';
import { connect } from 'react-redux';
import { bindActionCreators, Dispatch } from 'redux';
import ModulePage, { type ModulePageProps } from 'components/ModulePage';
import LeftSidebarLayout from 'layouts/LeftSidebar';
import {
  requestWorkflowCategories,
  updateWorkflowCategory,
  createWorkflowCategory,
  deleteWorkflowCategory,
} from 'application/actions/workflow';
import { SimpleTreeView } from '@mui/x-tree-view/SimpleTreeView';
import { TreeItem } from '@mui/x-tree-view/TreeItem';
import {
  Toolbar,
  Button,
  IconButton,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  TextField,
  Chip,
  Box,
} from '@mui/material';
import withStyles from '@mui/styles/withStyles';
import StringElement from 'components/JsonSchema/elements/StringElement';
import ProgressLine from 'components/Preloader/ProgressLine';
import CloseIcon from '@mui/icons-material/Close';
import EditIcon from '@mui/icons-material/Edit';
import MenuIcon from '@mui/icons-material/Menu';
import DriveFileMoveIcon from '@mui/icons-material/DriveFileMove';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import checkAccess from 'helpers/checkAccess';
import {
  type Category,
  buildCategoryTree,
  collectDescendantIds,
  getEffectiveParentId,
  getExpandableIds,
  getParentOptions,
  resolveDrop,
  toUpdatePayload,
  type CategoryNode,
} from './helpers';
import {
  CategoryDndContext,
  CategoryDragHandle,
  CategoryDropTarget,
  TopLevelDropZone,
} from './CategoryDnd';

const styles = {
  toolbar: {
    marginTop: 12,
    marginBottom: 12,
    display: 'flex',
    alignItems: 'baseline',
  },
  container: {
    height: 'calc(100% - 48px)',
    overflow: 'auto',
  },
  createButton: {
    marginLeft: 20,
  },
};

interface WorkflowCategoryListPageProps extends ModulePageProps {
  classes: Record<string, string>;
  categories?: Category[];
  userInfo: Record<string, unknown>;
  userUnits: unknown[];
  loading?: boolean;
  location: unknown;
  actions: {
    requestWorkflowCategories: (options?: Record<string, unknown>) => Promise<Category[] | Error>;
    createWorkflowCategory: (data: { name: string }) => Promise<Category>;
    updateWorkflowCategory: (id: string, data: Record<string, unknown>) => Promise<unknown>;
    deleteWorkflowCategory: (id: string) => Promise<unknown>;
  };
}

interface WorkflowCategoryListPageState {
  newCategoryName: string;
  error: Error | null;
  showErrorDialog: boolean;
  open: boolean;
  anchorEl: Element | null;
  userInput: string;
  activeItem: Category | Record<string, unknown>;
  loading: boolean;
  errorEmpty: { message: string } | null;
  moveOpen: boolean;
  moveParentId: string;
  expandedItems: string[];
  draggingId: string | null;
}

class WorkflowCategoryListPage extends ModulePage<WorkflowCategoryListPageProps> {
  state: WorkflowCategoryListPageState;

  constructor(props: WorkflowCategoryListPageProps) {
    super(props);
    this.state = {
      newCategoryName: '',
      error: null,
      showErrorDialog: false,
      open: false,
      anchorEl: null,
      userInput: '',
      activeItem: {},
      loading: false,
      errorEmpty: null,
      moveOpen: false,
      moveParentId: '0',
      expandedItems: [],
      draggingId: null,
    };
  }

  async componentDidMount() {
    super.componentDidMount?.();

    const { actions } = this.props;

    const categories = await actions.requestWorkflowCategories({ count: 1000 });

    if (categories instanceof Error) {
      this.setState({ error: categories });
      return;
    }

    this.setState({
      expandedItems: getExpandableIds(buildCategoryTree(categories || [])),
    });
  }

  handleCreateCategory = async () => {
    const { actions, t } = this.props;
    const { newCategoryName } = this.state;

    this.setState({ errorEmpty: null });

    if (!newCategoryName.length) {
      this.setState({ errorEmpty: { message: t?.('RequiredField') as string } });
      return;
    }

    const result = await actions.createWorkflowCategory({
      name: newCategoryName,
    });

    if (!(result instanceof Error)) {
      this.setState({ newCategoryName: '' });
    }
  };

  handleDelete = async () => {
    const { actions } = this.props;
    const {
      activeItem: { id },
    } = this.state as { activeItem: Category };

    this.handleMenuClose();

    const result = await actions.deleteWorkflowCategory(id as never);

    if (result instanceof Error) {
      this.setState({ error: result, showErrorDialog: true });
    }
  };

  moveCategory = async (categoryId: string, parentId: number): Promise<boolean> => {
    const { actions } = this.props;
    const categories = this.props.categories || [];
    const record = categories.find((item) => String(item.id) === String(categoryId));

    if (!record) return false;

    this.setState({ loading: true });

    const result = await actions.updateWorkflowCategory(
      record.id as never,
      toUpdatePayload(categories, record, { parentId }),
    );

    if (result instanceof Error) {
      this.setState({ loading: false });
      return false;
    }

    await actions.requestWorkflowCategories({ count: 1000 });

    this.setState(({ expandedItems }: WorkflowCategoryListPageState) => ({
      expandedItems:
        parentId !== 0 && !expandedItems.includes(String(parentId))
          ? [...expandedItems, String(parentId)]
          : expandedItems,
      loading: false,
    }));

    return true;
  };

  handleDragStart = (categoryId: string) => {
    this.setState({ draggingId: categoryId });
    this.handleMenuClose();
  };

  handleDragEnd = async (categoryId: string | null, overId: string | null) => {
    this.setState({ draggingId: null });

    if (this.state.loading) return;

    const parentId = resolveDrop(this.props.categories || [], categoryId, overId);

    if (parentId === null || categoryId === null) return;

    await this.moveCategory(categoryId, parentId);
  };

  handleDragCancel = () => this.setState({ draggingId: null });

  renderDragOverlay = (categoryId: string) => {
    const category = (this.props.categories || []).find(
      (item) => String(item.id) === categoryId,
    );

    return <Chip icon={<DragIndicatorIcon />} label={category?.name} />;
  };

  toggleMove = (open: boolean) => {
    this.handleMenuClose();

    if (open) {
      const { activeItem } = this.state as { activeItem: Category };
      this.setState({
        moveOpen: true,
        moveParentId: String(
          getEffectiveParentId(this.props.categories || [], activeItem),
        ),
        errorEmpty: null,
      });
      return;
    }

    this.setState({ moveOpen: false, errorEmpty: null });
  };

  handleSaveMove = async () => {
    const categories = this.props.categories || [];
    const { activeItem, moveParentId } = this.state as {
      activeItem: Category;
      moveParentId: string;
    };

    if (Number(moveParentId) === getEffectiveParentId(categories, activeItem)) {
      this.setState({ moveOpen: false });
      return;
    }

    const ok = await this.moveCategory(String(activeItem.id), Number(moveParentId));

    if (ok) {
      this.setState({ moveOpen: false });
    }
  };

  toggleChangeName = (open: boolean) => {
    this.setState({ open });
    this.handleMenuClose();
  };

  handleChangeName = (userInput: string) => this.setState({ userInput });

  handleSaveChangeName = async () => {
    const { actions, t } = this.props;
    const {
      activeItem,
      activeItem: { id },
      userInput,
    } = this.state as { activeItem: Category; userInput: string };

    if (!activeItem) return;

    if (!userInput.length) {
      this.setState({ errorEmpty: { message: t?.('RequiredField') as string } });
      return;
    }

    this.setState({ loading: true, errorEmpty: null });

    const categories = this.props.categories || [];
    const record =
      categories.find((item) => String(item.id) === String(id)) || activeItem;

    const result = await actions.updateWorkflowCategory(
      id as never,
      toUpdatePayload(categories, record, { name: userInput }),
    );

    if (result instanceof Error) {
      this.setState({ loading: false });
      return;
    }

    await actions.requestWorkflowCategories({ count: 1000 });

    this.setState({
      open: false,
      loading: false,
    });
  };

  handleMenuOpen = ({ currentTarget }: React.MouseEvent, activeItem: Category) => {
    this.setState({
      anchorEl: currentTarget,
      activeItem,
      userInput: activeItem.name,
      errorEmpty: null,
    });
  };

  handleMenuClose = () => this.setState({ anchorEl: null });

  renderContent = () => {
    const { t, classes, userInfo, userUnits } = this.props;
    const categories = this.props.categories || [];

    const {
      newCategoryName,
      error,
      showErrorDialog,
      open,
      anchorEl,
      userInput,
      loading,
      errorEmpty,
      moveOpen,
      moveParentId,
      expandedItems,
      draggingId,
      activeItem,
    } = this.state;

    const isEditable = checkAccess(
      { userHasUnit: [1000002] },
      userInfo,
      userUnits as never,
    );

    const nodes = buildCategoryTree(categories);
    const blockedIds =
      draggingId !== null
        ? collectDescendantIds(categories, draggingId).add(String(draggingId))
        : new Set<string>();

    const renderNode = (node: CategoryNode): React.ReactNode => {
      const nameLabel = (
        <Box
          component="span"
          sx={{ opacity: draggingId === String(node.id) ? 0.5 : 1 }}
        >
          {node.name}
        </Box>
      );

      const label = isEditable ? (
        <CategoryDropTarget
          categoryId={node.id}
          disabled={blockedIds.has(String(node.id))}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <CategoryDragHandle
              categoryId={node.id}
              label={t?.('DragCategory') as string}
              disabled={loading}
            />
            <Box sx={{ flexGrow: 1 }}>{nameLabel}</Box>
            <IconButton
              size="small"
              aria-label={t?.('EditCategory') as string}
              aria-haspopup="true"
              onClick={(event) => {
                event.stopPropagation();
                this.handleMenuOpen(event, node);
              }}
            >
              <MenuIcon />
            </IconButton>
          </Box>
        </CategoryDropTarget>
      ) : (
        nameLabel
      );

      return (
        <TreeItem key={String(node.id)} itemId={String(node.id)} label={label}>
          {node.children.map(renderNode)}
        </TreeItem>
      );
    };

    const tree = (
      <>
        {isEditable ? (
          <TopLevelDropZone
            label={t?.('TopLevelDropZone') as string}
            active={draggingId !== null}
            disabled={loading}
          />
        ) : null}
        <SimpleTreeView
          expandedItems={expandedItems}
          onExpandedItemsChange={(_event, itemIds) =>
            this.setState({ expandedItems: itemIds })
          }
          disableSelection={true}
        >
          {nodes.map(renderNode)}
        </SimpleTreeView>
      </>
    );

    return (
      <>
        {showErrorDialog && error ? (
          <Dialog
            open={true}
            onClose={() => this.setState({ showErrorDialog: false })}
          >
            <DialogTitle>{t?.('ErrorWhileDeletingCategory')}</DialogTitle>
            <DialogContent>
              <DialogContentText>
                {t?.('CategoryDeletingErrorMessage')}
              </DialogContentText>
            </DialogContent>
            <DialogActions>
              <Button
                onClick={() => this.setState({ showErrorDialog: false })}
                color="primary"
                autoFocus={true}
              >
                {t?.('CloseErrorDialog')}
              </Button>
            </DialogActions>
          </Dialog>
        ) : null}

        {isEditable && (
          <Toolbar className={classes.toolbar}>
            <StringElement
              required={true}
              noMargin={true}
              value={newCategoryName}
              onChange={(value: string) => this.setState({ newCategoryName: value })}
              maxLength={120}
              // here
              placeholder={t?.('Name')}
              darkTheme={true}
              variant={'outlined'}
              error={errorEmpty}
            />

            <Button
              variant="contained"
              color="primary"
              onClick={this.handleCreateCategory}
              className={classes.createButton}
            >
              {t?.('CreateCategory')}
            </Button>
          </Toolbar>
        )}

        <div className={classes.container}>
          {isEditable ? (
            <CategoryDndContext
              onDragStart={this.handleDragStart}
              onDragEnd={this.handleDragEnd}
              onDragCancel={this.handleDragCancel}
              renderOverlay={this.renderDragOverlay}
            >
              {tree}
            </CategoryDndContext>
          ) : (
            tree
          )}
        </div>

        <Menu
          anchorEl={anchorEl}
          open={!!anchorEl}
          onClose={this.handleMenuClose}
          keepMounted={true}
        >
          <MenuItem onClick={() => this.toggleChangeName(true)}>
            <ListItemIcon>
              <EditIcon />
            </ListItemIcon>
            <ListItemText primary={t?.('EditCategory')} />
          </MenuItem>
          <MenuItem onClick={() => this.toggleMove(true)}>
            <ListItemIcon>
              <DriveFileMoveIcon />
            </ListItemIcon>
            <ListItemText primary={t?.('MoveCategory')} />
          </MenuItem>
          <MenuItem onClick={this.handleDelete}>
            <ListItemIcon>
              <CloseIcon />
            </ListItemIcon>
            <ListItemText primary={t?.('DeleteCategory')} />
          </MenuItem>
        </Menu>

        <Dialog
          open={moveOpen}
          fullWidth={true}
          maxWidth="sm"
          onClose={() => this.toggleMove(false)}
        >
          <DialogTitle>{t?.('MoveCategoryTitle')}</DialogTitle>
          <DialogContent>
            <TextField
              select={true}
              fullWidth={true}
              margin="dense"
              label={t?.('ParentCategory')}
              value={moveParentId}
              onChange={(event) => this.setState({ moveParentId: event.target.value })}
            >
              <MenuItem value="0">{t?.('TopLevel')}</MenuItem>
              {getParentOptions(categories, (activeItem as Category).id).map(
                ({ id, name, depth }) => (
                  <MenuItem key={id} value={id} sx={{ pl: 2 + depth * 2 }}>
                    {name}
                  </MenuItem>
                ),
              )}
            </TextField>
            <ProgressLine loading={loading} />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => this.toggleMove(false)} color="primary">
              {t?.('CloseErrorDialog')}
            </Button>
            <Button onClick={this.handleSaveMove} variant="contained" color="primary">
              {t?.('Save')}
            </Button>
          </DialogActions>
        </Dialog>

        <Dialog
          open={open}
          fullWidth={true}
          maxWidth="sm"
          onClose={() => this.toggleChangeName(false)}
        >
          <DialogTitle>{t?.('ChangeCategoryNameTitle')}</DialogTitle>
          <DialogContent>
            <StringElement
              description={t?.('Name')}
              fullWidth={true}
              required={true}
              value={userInput}
              onChange={this.handleChangeName}
              error={errorEmpty}
              maxLength={255}
              darkTheme={true}
              variant={'outlined'}
            />
            <ProgressLine loading={loading} />
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => this.toggleChangeName(false)}
              color="primary"
            >
              {t?.('CloseErrorDialog')}
            </Button>
            <Button
              onClick={this.handleSaveChangeName}
              variant="contained"
              color="primary"
            >
              {t?.('Save')}
            </Button>
          </DialogActions>
        </Dialog>
      </>
    );
  };

  render = () => {
    const { t, title, loading, location } = this.props;

    return (
      <LeftSidebarLayout
        location={location}
        title={t?.(title as string)}
        loading={loading}
        flexContent={true}
      >
        {this.renderContent()}
      </LeftSidebarLayout>
    );
  };
}

const mapStateToProps = ({
  auth: { info, userUnits },
  workflow: { categories },
}: {
  auth: { info: Record<string, unknown>; userUnits: unknown[] };
  workflow: { categories: Category[] };
}) => ({
  categories,
  userInfo: info,
  userUnits,
});

const mapDispatchToProps = (dispatch: Dispatch) => ({
  actions: {
    deleteWorkflowCategory: bindActionCreators(
      deleteWorkflowCategory,
      dispatch,
    ),
    createWorkflowCategory: bindActionCreators(
      createWorkflowCategory,
      dispatch,
    ),
    updateWorkflowCategory: bindActionCreators(
      updateWorkflowCategory,
      dispatch,
    ),
    requestWorkflowCategories: bindActionCreators(
      requestWorkflowCategories,
      dispatch,
    ),
  },
});

const styled = withStyles(styles)(WorkflowCategoryListPage as never);
const translated = translate('WorkflowCategoryListPage')(styled as never);
export default connect(mapStateToProps as never, mapDispatchToProps)(translated as never);

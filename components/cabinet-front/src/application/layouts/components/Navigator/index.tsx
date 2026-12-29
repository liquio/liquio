/* eslint-disable @typescript-eslint/no-explicit-any */
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import * as MuiIcons from '@mui/icons-material';
import List from '@mui/material/List';
import withStyles from '@mui/styles/withStyles';
import MobileDetect from 'mobile-detect';
import PropTypes from 'prop-types';
import React from 'react';
import { connect } from 'react-redux';
import { translate } from 'react-translate';
import { bindActionCreators } from 'redux';
import { history } from 'store';

import { logout } from 'actions/auth';
import { getModules } from 'application';
import Scrollbar from 'components/Scrollbar';
import checkAccessHelper from 'helpers/checkAccess';
import { getCurrentLanguageCode, getTranslationCandidates } from 'helpers/localization';
import storage from 'helpers/storage';
import CategoryHeader from 'layouts/components/Navigator/CategoryHeader';
import Item from 'layouts/components/Navigator/Item';
import CreateTaskButton from 'modules/tasks/components/CreateTaskButton';

const styles = (theme: any) => ({
  list: {
    paddingLeft: 12,
    paddingRight: 12,
    paddingTop: 4
  },
  item: {
    paddingLeft: 0,
    paddingTop: 6,
    paddingBottom: 6,
    paddingRight: 0
  },
  itemCategory: {
    boxShadow: `0 -1px 0 ${theme?.borderColor || theme?.palette?.divider} inset`,
    paddingTop: 16,
    paddingBottom: 16
  },
  firebase: {
    fontSize: 24,
    fontFamily: theme.typography.fontFamily,
    color: theme.palette.common.white
  },
  itemActionable: {
    '&:hover': {
      backgroundColor: theme?.navLinkActive || theme?.palette?.action?.hover
    },
    '& svg': {
      fill: theme?.palette?.action?.active,
      backgroundColor: theme?.navLinkActive || theme?.palette?.action?.hover
    }
  },
  itemActiveItem: {
    color: theme?.palette?.primary?.main
  },
  itemPrimary: {
    color: 'inherit',
    fontSize: theme.typography.fontSize,
    '&$textDense': {
      fontSize: theme.typography.fontSize
    }
  },
  divider: {
    marginTop: 16
  },
  icon: {
    position: 'relative',
    top: '-1px',
    '& svg': {
      fontSize: 23
    }
  },
  sidebarWrapper: {
    height: '100%',
    position: 'fixed',
    '& > div': {
      minHeight: '100vh'
    }
  },
  emptyCreateButton: {
    marginTop: 12
  },
  actions: {
    padding: '16px 16px 40px 16px',
    '& p': {
      margin: 0,
      backgroundColor: theme?.palette?.background?.paper,
      borderRadius: '8px',
      height: '56px',
      fontWeight: 500,
      fontSize: '14px',
      lineHeight: '21px',
      display: 'flex',
      alignItems: 'center',
      '&:not(:last-child)': {
        marginBottom: 12
      }
    }
  },
  profile: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 12px',
    '& span': {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '12px'
    }
  },
  logout: {
    color: theme?.palette?.error?.main,
    justifyContent: 'center'
  },
  verticalScroll: {
    overflowY: 'auto'
  }
});

const prioritySort = (a: any, b: any) => {
  const aPriority = a.priority || 0;
  const bPriority = b.priority || 0;

  if (aPriority > bPriority) {
    return -1;
  }
  if (aPriority < bPriority) {
    return 1;
  }
  return 0;
};

const getFallbackCategories = () =>
  ([] as any[])
    .concat(...(getModules() as any[]).map((module) => module.navigation || []))
    .sort(prioritySort);

const resolveMenuName = (item: any, languageCode: string): string => {
  const translations = item?.translations;

  if (translations && typeof translations === 'object') {
    for (const candidate of getTranslationCandidates(languageCode)) {
      if (typeof translations[candidate] === 'string' && translations[candidate].trim()) {
        return translations[candidate];
      }
    }
  }

  return item?.name || '';
};

const resolveMenuIcon = (iconValue: any): React.ReactNode => {
  if (typeof iconValue !== 'string' || !iconValue.trim()) {
    return null;
  }

  if (
    iconValue.startsWith('data:image/') ||
    iconValue.startsWith('http://') ||
    iconValue.startsWith('https://') ||
    iconValue.startsWith('/')
  ) {
    return (
      <img
        src={iconValue}
        alt=""
        style={{ width: 24, height: 24, objectFit: 'contain', display: 'block' }}
      />
    );
  }

  const iconCandidates = [
    iconValue,
    iconValue.endsWith('Icon') ? iconValue.slice(0, -4) : `${iconValue}Icon`
  ];

  for (const candidate of iconCandidates) {
    const IconComponent = (MuiIcons as any)[candidate];

    if (IconComponent) {
      return <IconComponent />;
    }
  }

  return null;
};

const normalizeNavigationPath = (path: any): string => {
  if (typeof path !== 'string' || !path.length) {
    return '';
  }

  return path.replace(/\/+$/, '') || '/';
};

const isExternalUrl = (path: string) => /^https?:\/\//i.test(path);

const resolveItemPath = (basePath: any, itemPath: any): string => {
  if (typeof itemPath !== 'string' || !itemPath.length) {
    return normalizeNavigationPath(basePath);
  }

  if (isExternalUrl(itemPath)) {
    return itemPath;
  }

  if (itemPath.startsWith('/')) {
    return normalizeNavigationPath(itemPath);
  }

  const normalizedBasePath = normalizeNavigationPath(basePath);
  return normalizeNavigationPath(
    `${normalizedBasePath === '/' ? '' : normalizedBasePath}/${itemPath}`
  );
};

const resolveMenuId = (item: any, localizedName: string): string => {
  if (typeof item?.path === 'string' && item.path.length) {
    return item.path.replace(/^\//, '');
  }

  const nameSource = localizedName || item?.name || item?.id || 'menu-item';
  return String(nameSource)
    .toLowerCase()
    .replace(/[^a-z0-9а-яіїєґ/_-]+/gi, '-')
    .replace(/^-+|-+$/g, '');
};

// Items saved without rules have `{}`, which `checkAccess` would refuse to everybody. The submenu
// of the third level takes any `access` object as a rule, so empty ones are dropped for every level.
const resolveMenuAccess = (access: unknown) =>
  typeof access === 'object' && access !== null && Object.keys(access).length ? access : undefined;

const mapNavigationTree = (items: any[], languageCode: string, parentPath = ''): any[] =>
  (items || []).map((item: any) => {
    const path = resolveItemPath(parentPath, item?.path || item?.options?.route || '');
    const localizedName = resolveMenuName(item, languageCode);
    const children = Array.isArray(item.children)
      ? mapNavigationTree(item.children, languageCode, path || parentPath)
      : [];

    return {
      id: resolveMenuId({ ...item, path }, localizedName),
      title: localizedName || item?.name || item?.id,
      name: localizedName || item?.name,
      path: path || undefined,
      icon: resolveMenuIcon(item?.icon),
      access: resolveMenuAccess(item?.access),
      ...(children.length ? { children } : {})
    };
  });

const Navigator = (rawProps: any) => {
  // React 19 dropped `defaultProps` support for function components, so the
  // defaults formerly declared via `Navigator.defaultProps` below are
  // applied here instead, ahead of destructuring, to preserve exact
  // behavior.
  const props = {
    ...rawProps,
    location: rawProps.location ?? { pathname: '' },
    navigationTree: rawProps.navigationTree ?? null,
  };
  const {
    classes,
    location,
    location: { pathname },
    handleDrawerToggle,
    breadcrumbs,
    t,
    actions,
    navigationTree
  } = props;

  const [categories, setCategories] = React.useState<any[]>([]);
  const [expanded, setExpanded] = React.useState(() => {
    const saved = storage.getItem('expandedCategories');

    if (saved) {
      return saved.split(',');
    }

    return ['Tasks', 'Workflow'];
  });

  const [isMobile] = React.useState(() => {
    const md = new MobileDetect(window.navigator.userAgent);
    const isMobile = !!md.mobile();
    return isMobile;
  });

  const checkAccess = React.useCallback(
    ({ access }: any) => {
      const { userUnits, userInfo } = props;
      return !access || checkAccessHelper(access, userInfo, userUnits);
    },
    [props]
  );

  React.useEffect(() => {
    if (Array.isArray(navigationTree) && navigationTree.length) {
      setCategories(mapNavigationTree(navigationTree, getCurrentLanguageCode() || ''));
      return;
    }

    setCategories(getFallbackCategories());
  }, [navigationTree]);

  React.useEffect(() => {
    storage.setItem('expandedCategories', expanded.join(','));
  }, [expanded]);

  const contentWithoutScroll = React.useCallback(() => {
    const expandedCategory = (id: string) => {
      if (expanded.includes(id)) {
        setExpanded(expanded.filter((item) => item !== id));
      } else {
        setExpanded([...expanded, id]);
      }
    };

    const onRedirectCallback = () => {
      const callback = breadcrumbs?.[0]?.callback;
      return callback && callback();
    };

    const handleLogout = () => {
      actions.logout(true);
    };
    return (
      <>
        <List className={classes.list} disablePadding={true}>
          {categories.filter(checkAccess).map((category: any, categoryKey: number) => {
            const children = (category.children || []).filter(checkAccess);

            return (
              <li key={categoryKey}>
                {category.id ? (
                  <CategoryHeader
                    pathname={pathname}
                    oneChild={children.length === 1 && !category.renderHeaderAnyway}
                    isParent={!!children.length}
                    expanded={expanded}
                    expandedCategory={expandedCategory}
                    onRedirectCallback={onRedirectCallback}
                    {...category}
                  >
                    {children.map((child: any, childKey: number) => {
                      return child.Component ? (
                        <child.Component key={childKey} location={location} />
                      ) : (
                        <Item key={childKey} menuItem={child} />
                      );
                    })}
                  </CategoryHeader>
                ) : null}
                {category.Component ? (
                  <category.Component location={location} handleDrawerToggle={handleDrawerToggle} />
                ) : null}
              </li>
            );
          })}
        </List>
        {isMobile ? (
          <div className={classes.actions}>
            <p
              aria-label={t('MyProfile')}
              onClick={() => {
                history.push('/profile');
              }}
              className={classes.profile}
            >
              <span>
                <AccountCircleOutlinedIcon />
                {t('MyProfile')}
              </span>
              <KeyboardArrowRightIcon />
            </p>
            <p aria-label={t('Logout')} onClick={handleLogout} className={classes.logout}>
              {t('Logout')}
            </p>
          </div>
        ) : null}
      </>
    );
  }, [
    categories,
    classes,
    expanded,
    handleDrawerToggle,
    isMobile,
    location,
    pathname,
    t,
    actions,
    breadcrumbs,
    checkAccess
  ]);

  return (
    <>
      {checkAccess({
        access: {
          isUnitedUser: false,
          unitHasAccessTo: 'navigation.tasks.CreateTaskButton'
        }
      }) ? (
        <CreateTaskButton isSidebar={true} />
      ) : (
        <div className={classes.emptyCreateButton} />
      )}

      {isMobile ? (
        <div className={classes.verticalScroll}>{contentWithoutScroll()}</div>
      ) : (
        <Scrollbar options={{ suppressScrollX: true }}>{contentWithoutScroll()}</Scrollbar>
      )}
    </>
  );
};

Navigator.propTypes = {
  classes: PropTypes.object.isRequired,
  location: PropTypes.object,
  userUnits: PropTypes.object.isRequired,
  userInfo: PropTypes.object.isRequired,
  navigationTree: PropTypes.array,
  handleDrawerToggle: PropTypes.func.isRequired
};

const mapDispatchToProps = (dispatch: any) => ({
  actions: {
    logout: bindActionCreators(logout, dispatch)
  }
});

const mapStateToProps = ({ auth: { userUnits, info }, app: { navigationTree } }: any) => ({
  userUnits,
  userInfo: info,
  navigationTree
});

const translated = translate('Navigator')(Navigator as any);
const styled = withStyles(styles as any)(translated as any);
export default connect(mapStateToProps, mapDispatchToProps)(styled);

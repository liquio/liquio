import React, { Fragment } from 'react';
import { translate } from 'react-translate';
import { Button, Paper, Typography } from '@mui/material';
import withStyles from '@mui/styles/withStyles';
import LeftSidebarLayout, { Content } from 'layouts/LeftSidebar';

const styles = {
  wrapper: {
    backgroundColor: '#eeeeee',
    marginTop: 20
  },
  paper: {
    marginTop: 20,
    padding: 15
  },
  button: {
    marginTop: 20
  }
};

interface SettingsProps {
  t: (key: string) => string;
  classes: Record<string, string>;
  title?: string;
  loading?: boolean;
  location?: unknown;
}

class Settings extends React.Component<SettingsProps> {
  renderBody() {
    const { t, classes } = this.props;

    return (
      <Fragment>
        <div className={classes.wrapper}>
          <Paper className={classes.paper} elevation={1}>
            <Typography variant="h5" component="h3">
              {t('Import')}
            </Typography>
            <Typography component="p">{t('ImportDescription')}</Typography>
            <Button variant="contained" color="primary" className={classes.button}>
              {t('ImportFromFile')}
            </Button>
          </Paper>
        </div>

        <div className={classes.wrapper}>
          <Paper className={classes.paper} elevation={1}>
            <Typography variant="h5" component="h3">
              {t('Export')}
            </Typography>
            <Typography component="p">{t('ExportDescription')}</Typography>
            <Button variant="contained" color="primary" className={classes.button}>
              {t('Upload')}
            </Button>
          </Paper>
        </div>
      </Fragment>
    );
  }

  render() {
    const { t, title, loading, location } = this.props;

    return (
      <LeftSidebarLayout location={location} title={t(title as string)} loading={loading}>
        <Content>{this.renderBody()}</Content>
      </LeftSidebarLayout>
    );
  }
}

const styled = withStyles(styles)(Settings as never);
export default translate('Settings')(styled as never) as unknown as React.ComponentType<
  Record<string, unknown>
>;

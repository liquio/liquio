import React from 'react';
import { IconButton, IconButtonProps } from '@mui/material';

interface ActionsCellItemProps {
  icon: React.ReactElement;
  label: string; // the accessible name; no visible text
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  [key: string]: unknown; // passed on to the button, so that MUI's Tooltip works around it
}

// A button for a row of `DataGridPremium`; MUI's `GridActionsCellItem` only works in MUI's own grid.
// `ref` arrives as a prop (React 19) and reaches the button with the rest.
const ActionsCellItem = ({ icon, label, ...buttonProps }: ActionsCellItemProps) => (
  <IconButton {...(buttonProps as IconButtonProps)} size="small" aria-label={label}>
    {icon}
  </IconButton>
);

export default ActionsCellItem;

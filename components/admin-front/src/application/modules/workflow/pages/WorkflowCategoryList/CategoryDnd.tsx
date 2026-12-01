import React, { useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { Box, IconButton } from '@mui/material';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import {
  type Category,
  TOP_LEVEL_DROP_ID,
  dragIdFor,
  dropIdFor,
  parseCategoryDndId,
} from './helpers';

export const CategoryDndContext: React.FC<{
  onDragStart: (categoryId: string) => void;
  onDragEnd: (categoryId: string | null, overId: string | null) => void;
  onDragCancel: () => void;
  renderOverlay: (categoryId: string) => React.ReactNode;
  children: React.ReactNode;
}> = ({ onDragStart, onDragEnd, onDragCancel, renderOverlay, children }) => {
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const handleDragStart = ({ active }: DragStartEvent) => {
    const id = parseCategoryDndId(active.id);
    if (id === null) return;
    setActiveId(id);
    onDragStart(id);
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    onDragEnd(parseCategoryDndId(active.id), over ? String(over.id) : null);
  };

  const handleDragCancel = () => {
    setActiveId(null);
    onDragCancel();
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      {children}
      <DragOverlay>{activeId ? renderOverlay(activeId) : null}</DragOverlay>
    </DndContext>
  );
};

export const CategoryDragHandle: React.FC<{
  categoryId: Category['id'];
  label: string;
  disabled?: boolean;
}> = ({ categoryId, label, disabled }) => {
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: dragIdFor(categoryId),
    disabled,
  });

  return (
    <IconButton
      size="small"
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-label={label}
      sx={{ cursor: 'grab', touchAction: 'none' }}
      onClick={(event) => event.stopPropagation()}
    >
      <DragIndicatorIcon fontSize="small" />
    </IconButton>
  );
};

export const CategoryDropTarget: React.FC<{
  categoryId: Category['id'];
  disabled: boolean;
  children: React.ReactNode;
}> = ({ categoryId, disabled, children }) => {
  const { isOver, setNodeRef } = useDroppable({
    id: dropIdFor(categoryId),
    disabled,
  });
  const highlighted = isOver && !disabled;

  return (
    <Box
      ref={setNodeRef}
      data-testid={dropIdFor(categoryId)}
      data-disabled={disabled ? 'true' : 'false'}
      sx={
        highlighted
          ? { outline: '2px dashed', outlineColor: 'primary.main', bgcolor: 'action.hover' }
          : undefined
      }
    >
      {children}
    </Box>
  );
};

export const TopLevelDropZone: React.FC<{
  label: string;
  active: boolean;
  disabled: boolean;
}> = ({ label, active, disabled }) => {
  const { isOver, setNodeRef } = useDroppable({
    id: TOP_LEVEL_DROP_ID,
    disabled,
  });

  return (
    <Box
      ref={setNodeRef}
      role="region"
      aria-label={label}
      data-testid={TOP_LEVEL_DROP_ID}
      sx={{
        width: '100%',
        boxSizing: 'border-box',
        p: 1,
        mb: 1,
        border: '2px dashed',
        borderColor: active || isOver ? 'primary.main' : 'divider',
        bgcolor: isOver && !disabled ? 'action.hover' : undefined,
        textAlign: 'center',
      }}
    >
      {label}
    </Box>
  );
};

import React from 'react';
import { useTranslate } from 'react-translate';

interface ControlErrorBoundaryProps {
  children?: React.ReactNode;
  path: string;
  control: string;
  resetKey: string;
}

interface ControlErrorBoundaryState {
  error: Error | null;
}

const ControlRenderError = () => {
  const t = useTranslate('Elements');
  return (
    <div
      role="alert"
      style={{ padding: '8px 0', fontSize: 14, color: '#d32f2f' }}
    >
      {t('ControlRenderError')}
    </div>
  );
};

class ControlErrorBoundary extends React.Component<
  ControlErrorBoundaryProps,
  ControlErrorBoundaryState
> {
  state: ControlErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ControlErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    const { control, path } = this.props;
    console.error('Form control failed to render', {
      control,
      path,
      error,
      componentStack: info.componentStack,
    });
  }

  componentDidUpdate(prev: ControlErrorBoundaryProps) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return <ControlRenderError />;
    }
    return this.props.children;
  }
}

export default ControlErrorBoundary;

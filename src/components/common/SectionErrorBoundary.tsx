import React from 'react';
import { RefreshCw, ArrowLeft } from 'lucide-react';

interface SectionErrorBoundaryProps {
  sectionName: string;
  onBackToHome?: () => void;
  children: React.ReactNode;
}

interface SectionErrorBoundaryState {
  hasError: boolean;
}

export class SectionErrorBoundary extends React.Component<
  SectionErrorBoundaryProps,
  SectionErrorBoundaryState
> {
  constructor(props: SectionErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): SectionErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: unknown) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn(`[SectionIsolation:${this.props.sectionName}]`, error);
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false });
  };

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60vh] flex items-center justify-center p-6">
          <div className="max-w-sm w-full rounded-2xl ml-glass-elevated p-6 text-center space-y-4">
            <h2 className="text-base font-extrabold text-[var(--text-primary)]">
              এই অংশে একটি সাময়িক সমস্যা হয়েছে
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              অ্যাপের বাকি সব অংশ স্বাভাবিকভাবে চলছে। নিচে ক্লিক করে আবার চালু করুন।
            </p>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleReset}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-xs font-bold cursor-pointer hover:opacity-90"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>পুনরায় চালু করুন</span>
              </button>
              {this.props.onBackToHome && (
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false });
                    this.props.onBackToHome?.();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl ml-glass-chip text-[var(--text-primary)] text-xs font-bold cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>হোমে যান</span>
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

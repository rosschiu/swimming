type Props = {
  label: string;
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
};

export default function RefreshButton({ label, loading, disabled, onClick }: Props) {
  return (
    <button
      type="button"
      className={loading ? 'outline icon-refresh-btn spinning' : 'outline icon-refresh-btn'}
      aria-label={label}
      title={label}
      disabled={disabled ?? loading}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
        <path d="M21 3v6h-6" />
      </svg>
    </button>
  );
}

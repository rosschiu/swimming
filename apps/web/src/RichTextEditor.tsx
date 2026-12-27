import { useEffect, useRef, useState } from 'react';
import { isSafeHttpUrl, plainTextToHtml, sanitizeResourceHtml } from './richText';
import type { Translate } from './useProtectedRequest';

type Props = {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (html: string) => void;
  t: Translate;
};

const TEXT_COLORS = [
  { hex: '#2b2d42', en: 'Charcoal', zh: '深灰' },
  { hex: '#0096c7', en: 'Pool Blue', zh: '泳池藍' },
  { hex: '#045d47', en: 'Seafoam Green', zh: '薄荷綠' },
  { hex: '#d6345b', en: 'Alert Red', zh: '警示紅' },
  { hex: '#b57200', en: 'Warm Amber', zh: '暖琥珀' },
];

const HIGHLIGHT_COLORS = [
  { hex: '#fff0b3', en: 'Sunshine highlight', zh: '陽光黃螢光' },
  { hex: '#e0f4fc', en: 'Aqua highlight', zh: '淺藍螢光' },
  { hex: '#d9fbf0', en: 'Mint highlight', zh: '薄荷螢光' },
];

export default function RichTextEditor({ id, label, value, disabled = false, onChange, t }: Props) {
  const editorRef = useRef<HTMLDivElement>(null);
  const savedRange = useRef<Range | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkText, setLinkText] = useState('');
  const [linkError, setLinkError] = useState('');
  const [customColor, setCustomColor] = useState('#0096c7');

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    el.innerHTML = plainTextToHtml(value);
    // Initialize editor content on mount (parent passes a fresh key per resource).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function emitChange() {
    const el = editorRef.current;
    if (!el) return;
    const text = (el.textContent ?? '').trim();
    if (!text && !el.querySelector('hr')) {
      onChange('');
      return;
    }
    onChange(sanitizeResourceHtml(el.innerHTML));
  }

  function saveSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRange.current = sel.getRangeAt(0).cloneRange();
    }
  }

  function restoreSelection() {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRange.current) {
      sel.removeAllRanges();
      sel.addRange(savedRange.current);
    }
  }

  function runCommand(command: string, commandValue?: string) {
    if (disabled) return;
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    if (typeof document.execCommand === 'function') {
      document.execCommand(command, false, commandValue);
    }
    saveSelection();
    emitChange();
  }

  function applyTextColor(hex: string) {
    setCustomColor(hex);
    runCommand('foreColor', hex);
  }

  function applyHighlight(hex: string) {
    if (disabled) return;
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    if (typeof document.execCommand === 'function') {
      if (!document.execCommand('hiliteColor', false, hex)) {
        document.execCommand('backColor', false, hex);
      }
    }
    saveSelection();
    emitChange();
  }

  function openLinkBar() {
    saveSelection();
    const selectedText = window.getSelection()?.toString().trim() ?? '';
    setLinkText(selectedText);
    setLinkUrl('https://');
    setLinkError('');
    setLinkOpen(open => !open);
  }

  function insertLink() {
    const trimmedUrl = linkUrl.trim();
    if (!isSafeHttpUrl(trimmedUrl)) {
      setLinkError(t('Enter a valid http:// or https:// URL.', '請輸入有效的 http:// 或 https:// 網址。'));
      return;
    }
    const el = editorRef.current;
    if (!el) return;
    restoreSelection();
    const anchorText = linkText.trim() || trimmedUrl;
    const a = document.createElement('a');
    a.href = trimmedUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = anchorText;

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(a);
      range.setStartAfter(a);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      el.appendChild(a);
    }
    setLinkOpen(false);
    setLinkError('');
    setLinkText('');
    setLinkUrl('https://');
    emitChange();
  }

  return (
    <div className="cms-editor">
      <div className="cms-toolbar" role="toolbar" aria-label={t('Rich text formatting toolbar', '文字格式工具列')}>
        <div className="cms-toolbar-group">
          <button type="button" className="cms-tool-btn" disabled={disabled} title={t('Bold', '粗體')} aria-label={t('Bold', '粗體')} onMouseDown={e => e.preventDefault()} onClick={() => runCommand('bold')}><strong>B</strong></button>
          <button type="button" className="cms-tool-btn" disabled={disabled} title={t('Italic', '斜體')} aria-label={t('Italic', '斜體')} onMouseDown={e => e.preventDefault()} onClick={() => runCommand('italic')}><em>I</em></button>
          <button type="button" className="cms-tool-btn" disabled={disabled} title={t('Underline', '底線')} aria-label={t('Underline', '底線')} onMouseDown={e => e.preventDefault()} onClick={() => runCommand('underline')}><u>U</u></button>
          <button type="button" className="cms-tool-btn" disabled={disabled} title={t('Heading', '標題')} aria-label={t('Heading', '標題')} onMouseDown={e => e.preventDefault()} onClick={() => runCommand('formatBlock', '<h3>')}>H3</button>
          <button type="button" className="cms-tool-btn" disabled={disabled} title={t('Paragraph', '段落')} aria-label={t('Paragraph', '段落')} onMouseDown={e => e.preventDefault()} onClick={() => runCommand('formatBlock', '<p>')}>P</button>
          <button type="button" className="cms-tool-btn" disabled={disabled} title={t('Bullet list', '項目符號清單')} aria-label={t('Bullet list', '項目符號清單')} onMouseDown={e => e.preventDefault()} onClick={() => runCommand('insertUnorderedList')}>• {t('List', '清單')}</button>
          <button type="button" className="cms-tool-btn" disabled={disabled} title={t('Numbered list', '編號清單')} aria-label={t('Numbered list', '編號清單')} onMouseDown={e => e.preventDefault()} onClick={() => runCommand('insertOrderedList')}>1. {t('List', '編號')}</button>
        </div>

        <div className="cms-toolbar-group">
          <span className="cms-group-label">{t('Color', '顏色')}</span>
          {TEXT_COLORS.map(c => (
            <button
              key={c.hex}
              type="button"
              className="cms-swatch-btn"
              disabled={disabled}
              title={t(`Text color: ${c.en}`, `文字顏色：${c.zh}`)}
              aria-label={t(`Text color: ${c.en}`, `文字顏色：${c.zh}`)}
              style={{ backgroundColor: c.hex }}
              onMouseDown={e => e.preventDefault()}
              onClick={() => applyTextColor(c.hex)}
            />
          ))}
          <label className="cms-color-picker-wrap" title={t('Custom text color', '自訂文字顏色')}>
            <span className="sr-only">{t('Custom text color', '自訂文字顏色')}</span>
            <input
              type="color"
              disabled={disabled}
              value={customColor}
              aria-label={t('Custom text color', '自訂文字顏色')}
              onChange={e => applyTextColor(e.target.value)}
            />
          </label>
        </div>

        <div className="cms-toolbar-group">
          <span className="cms-group-label">{t('Highlight', '螢光')}</span>
          {HIGHLIGHT_COLORS.map(c => (
            <button
              key={c.hex}
              type="button"
              className="cms-swatch-btn cms-swatch-light"
              disabled={disabled}
              title={t(c.en, c.zh)}
              aria-label={t(c.en, c.zh)}
              style={{ backgroundColor: c.hex }}
              onMouseDown={e => e.preventDefault()}
              onClick={() => applyHighlight(c.hex)}
            />
          ))}
        </div>

        <div className="cms-toolbar-group">
          <button
            type="button"
            className={linkOpen ? 'cms-tool-btn cms-tool-active' : 'cms-tool-btn'}
            disabled={disabled}
            aria-expanded={linkOpen}
            onMouseDown={e => e.preventDefault()}
            onClick={openLinkBar}
          >
            {t('Link', '插入連結')}
          </button>
          <button type="button" className="cms-tool-btn" disabled={disabled} title={t('Clear formatting', '清除格式')} aria-label={t('Clear formatting', '清除格式')} onMouseDown={e => e.preventDefault()} onClick={() => runCommand('removeFormat')}>
            {t('Clear', '清除格式')}
          </button>
        </div>
      </div>

      {linkOpen && (
        <div className="cms-link-bar" role="region" aria-label={t('Insert hyperlink', '插入超連結')}>
          <div>
            <label htmlFor={`${id}-link-text`}>{t('Link label', '連結文字')}</label>
            <input
              id={`${id}-link-text`}
              type="text"
              placeholder={t('e.g. Official Notice', '例如：官方通告')}
              value={linkText}
              onChange={e => setLinkText(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor={`${id}-link-url`}>{t('Link URL (https://…)', '網址 (https://…)')}</label>
            <input
              id={`${id}-link-url`}
              type="url"
              placeholder="https://www.dikwing.com.hk/"
              value={linkUrl}
              onChange={e => setLinkUrl(e.target.value)}
            />
          </div>
          <div className="cms-link-actions">
            <button type="button" onClick={insertLink}>{t('Insert link', '插入連結')}</button>
            <button type="button" className="outline" onClick={() => { setLinkOpen(false); setLinkError(''); }}>{t('Cancel', '取消')}</button>
          </div>
          {linkError && <p role="alert" className="error full-row">{linkError}</p>}
        </div>
      )}

      <div
        id={id}
        ref={editorRef}
        className="cms-content"
        contentEditable={!disabled}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        suppressContentEditableWarning
        onInput={emitChange}
        onBlur={() => { saveSelection(); emitChange(); }}
        onKeyUp={saveSelection}
        onMouseUp={saveSelection}
      />
    </div>
  );
}

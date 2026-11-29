import React, { useEffect, useRef, useState } from 'react';
import { loadFontPreviews, previewFamily } from '@/lib/fonts';

// The font selector, with every name shown in its own typeface. A native <select>
// can't do that on a Mac (it ignores option fonts), so this is a small listbox.
const stack = (font) => `"${font}", ${previewFamily(font)}, sans-serif`;

export default function FontPicker({ value, fonts, onChange }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    const current = listRef.current?.querySelector('[aria-selected="true"]');
    (current || listRef.current?.firstElementChild)?.focus();
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const pick = (font) => { onChange(font); setOpen(false); };
  const onListKey = (e) => {
    const items = [...listRef.current.children];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(i + 1, items.length - 1)]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[Math.max(i - 1, 0)]?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); boxRef.current.querySelector('button')?.focus(); }
  };

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onMouseEnter={loadFontPreviews}
        onFocus={loadFontPreviews}
        onClick={() => { loadFontPreviews(); setOpen(o => !o); }}
        className="w-full p-2 border rounded bg-white text-left flex justify-between items-center"
      >
        <span style={{ fontFamily: stack(value) }}>{value}</span>
        <span aria-hidden="true" className="text-gray-400 text-xs">▾</span>
      </button>
      {open && (
        <ul
          ref={listRef}
          role="listbox"
          aria-label="Font"
          onKeyDown={onListKey}
          className="absolute z-20 mt-1 w-full max-h-80 overflow-auto bg-white border rounded shadow-lg py-1"
        >
          {fonts.map(font => (
            <li
              key={font}
              role="option"
              aria-selected={font === value}
              tabIndex={-1}
              onClick={() => pick(font)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(font); } }}
              className={`px-3 py-1.5 cursor-pointer text-lg outline-none hover:bg-gray-100 focus:bg-gray-100 ${font === value ? 'bg-gray-50 font-medium' : ''}`}
              style={{ fontFamily: stack(font) }}
            >
              {font}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

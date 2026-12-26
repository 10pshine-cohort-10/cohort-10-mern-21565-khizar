import { useEffect, useState } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';

const extensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    link: false,
    horizontalRule: false,
  }),
];

function Toolbar({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const [current, setCurrent] = useState(0);
  const actions = [
    {
      label: 'Bold',
      icon: <b>B</b>,
      active: editor.isActive('bold'),
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: 'Italic',
      icon: <i>I</i>,
      active: editor.isActive('italic'),
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: 'Underline',
      icon: <u>U</u>,
      active: editor.isActive('underline'),
      run: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      label: 'Strikethrough',
      icon: <s>S</s>,
      active: editor.isActive('strike'),
      run: () => editor.chain().focus().toggleStrike().run(),
    },
    {
      label: 'H2 heading',
      icon: 'H2',
      active: editor.isActive('heading', { level: 2 }),
      run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: 'H3 heading',
      icon: 'H3',
      active: editor.isActive('heading', { level: 3 }),
      run: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
    },
    {
      label: 'Bulleted list',
      icon: '• ≡',
      active: editor.isActive('bulletList'),
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: 'Numbered list',
      icon: (
        <svg
          aria-hidden="true"
          width="22"
          height="18"
          viewBox="0 0 22 18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2 3l2-1v5M2 7h4M2 12a2 2 0 1 1 3 1.5L2 16h4M10 4h10M10 9h10M10 14h10" />
        </svg>
      ),
      active: editor.isActive('orderedList'),
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
    {
      label: 'Block quote',
      icon: '“ ”',
      active: editor.isActive('blockquote'),
      run: () => editor.chain().focus().toggleBlockquote().run(),
    },
    {
      label: 'Undo',
      icon: '↶',
      active: undefined,
      run: () => editor.chain().focus().undo().run(),
    },
    {
      label: 'Redo',
      icon: '↷',
      active: undefined,
      run: () => editor.chain().focus().redo().run(),
    },
  ];
  return (
    <div
      className="tools"
      role="toolbar"
      aria-label="Text formatting"
      onKeyDown={(event) => {
        const last = actions.length - 1;
        let next;
        switch (event.key) {
          case 'ArrowLeft':
            next = current === 0 ? last : current - 1;
            break;
          case 'ArrowRight':
            next = current === last ? 0 : current + 1;
            break;
          case 'Home':
            next = 0;
            break;
          case 'End':
            next = last;
            break;
          default:
            return;
        }
        event.preventDefault();
        event.currentTarget.querySelectorAll('button')[next].focus();
      }}
    >
      {actions.map(({ label, icon, active, run }, index) => (
        <button
          key={label}
          tabIndex={current === index ? 0 : -1}
          onFocus={() => setCurrent(index)}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={run}
        >
          {icon}
        </button>
      ))}
    </div>
  );
}

type Props = {
  initialHtml?: string;
  disabled: boolean;
  invalid: boolean;
  onChange: (html: string) => void;
};
export default function RichTextEditor({
  initialHtml = '',
  disabled,
  invalid,
  onChange,
}: Props) {
  const editor = useEditor({
    extensions,
    content: initialHtml,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': 'Note body',
        'aria-multiline': 'true',
        'aria-readonly': String(disabled),
        'aria-invalid': String(invalid),
        ...(invalid && { 'aria-describedby': 'note-error' }),
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? '' : editor.getHTML()),
  });
  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [editor, disabled]);
  return (
    <div className="rich-text" data-empty={editor?.isEmpty}>
      {editor && <Toolbar editor={editor} disabled={disabled} />}
      <EditorContent editor={editor} />
    </div>
  );
}

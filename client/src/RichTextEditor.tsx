import { useEffect } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';

const extensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    link: false,
    horizontalRule: false,
    codeBlock: false,
    code: false,
  }),
];

function Toolbar({ editor, disabled }: { editor: Editor; disabled: boolean }) {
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
      label: 'Heading 2',
      icon: 'H2',
      active: editor.isActive('heading', { level: 2 }),
      run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: 'Heading 3',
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
      icon: '1 ≡',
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
    <div className="tools" role="group" aria-label="Text formatting">
      {actions.map(({ label, icon, active, run }) => (
        <button
          key={label}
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
  onChange: (html: string) => void;
};
export default function RichTextEditor({
  initialHtml = '',
  disabled,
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

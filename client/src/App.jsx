export default function App() {
  return (
    <main className="welcome">
      <p className="eyebrow">Your personal workspace</p>
      <h1>{import.meta.env.VITE_APP_NAME || 'Notes App'}</h1>
      <p>A place for your ideas, plans, and everyday notes.</p>
      <p className="notice">
        Coming soon: private accounts and rich text notes.
      </p>
    </main>
  );
}

export default function App() {
  return (
    <main className="welcome">
      <p className="eyebrow">My personal workspace</p>
      <h1>{import.meta.env.VITE_APP_NAME || 'My Notes'}</h1>
      <p>I keep my ideas, plans, and everyday notes here.</p>
      <p className="notice">
        I'll be able to sign in and write private, formatted notes here soon.
      </p>
    </main>
  );
}

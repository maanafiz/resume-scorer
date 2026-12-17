type User = { name: string; email: string; image: string } | null;

export default function TopBar({ user, signOutAction }: { user?: User; signOutAction?: () => Promise<void> }) {
  return (
    <header className="topbar">
      <a href="/" className="brand" style={{ color: "inherit", textDecoration: "none" }}>
        <span className="mark" aria-hidden />
        Resume Scorer
      </a>
      <span className="spacer" />
      {user && (
        <div className="user">
          {user.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="avatar" src={user.image} alt="" referrerPolicy="no-referrer" />
          ) : null}
          <span className="email">{user.email}</span>
          {signOutAction && (
            <form action={signOutAction}>
              <button className="btn small ghost" type="submit">Sign out</button>
            </form>
          )}
        </div>
      )}
    </header>
  );
}

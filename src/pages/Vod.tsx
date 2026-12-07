/** The VOD library: mount, then a path inside it. This page is a stub until its task builds it. */
export function Vod({ mount, path }: { mount?: string; path?: string }) {
  return (
    <section className="page">
      <h1>VOD</h1>
      <p className="page-note">
        This page isn't built yet.
        {mount !== undefined && (
          <>
            {' '}
            Mount <code>{mount}</code>
            {path !== undefined && path !== '' && (
              <>
                , path <code>{path}</code>
              </>
            )}
            .
          </>
        )}
      </p>
    </section>
  );
}

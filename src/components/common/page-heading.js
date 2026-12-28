export default function PageHeading({ eyebrow, title, description }) {
  return (
    <header className="mb-7 max-w-3xl sm:mb-9">
      {eyebrow ? (
        <p className="mb-2 text-sm font-semibold text-brand">{eyebrow}</p>
      ) : null}
      <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
        {title}
      </h1>
      {description ? (
        <p className="mt-3 max-w-2xl text-sm leading-7 text-muted sm:text-base">
          {description}
        </p>
      ) : null}
    </header>
  );
}

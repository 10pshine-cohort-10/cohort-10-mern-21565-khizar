import { useEffect, useRef } from 'react';

export default function PageHeading({
  children,
  id,
  describedBy,
}: {
  children: string;
  id?: string;
  describedBy?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <h1 id={id} aria-describedby={describedBy} ref={heading} tabIndex={-1}>
      {children}
    </h1>
  );
}

type PersonAvatarProps = {
  firstName: string;
  lastName: string;
  profileImage?: { downloadUrl: string } | null;
  size?: 'sm' | 'md' | 'lg';
  decorative?: boolean;
};

/** The profile image, or the initials where there is none. */
export function PersonAvatar({
  firstName,
  lastName,
  profileImage,
  size = 'md',
  decorative = false,
}: PersonAvatarProps) {
  const name = `${firstName} ${lastName}`;
  const className = `person-avatar person-avatar--${size}`;

  if (profileImage) {
    return <img className={className} src={profileImage.downloadUrl} alt={decorative ? '' : `${name} profile`} />;
  }

  return (
    <span
      className={`${className} person-avatar--fallback`}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : `${name} has no profile image`}
      role={decorative ? undefined : 'img'}
      // Drawn by the stylesheet, so the initials are part of the picture and not of the text around it.
      data-initials={`${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase()}
    />
  );
}

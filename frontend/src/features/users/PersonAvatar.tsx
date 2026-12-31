import { DrawnPicture } from './DrawnPicture';

type PersonAvatarProps = {
  personId: string;
  name: string;
  profileImage?: { downloadUrl: string } | null;
  size?: 'sm' | 'md' | 'lg';
  decorative?: boolean;
};

/** The profile image, or a drawn picture where there is none. */
export function PersonAvatar({ personId, name, profileImage, size = 'md', decorative = false }: PersonAvatarProps) {
  const className = `person-avatar person-avatar--${size}`;
  return profileImage ? (
    <img className={className} src={profileImage.downloadUrl} alt={decorative ? '' : `${name} profile`} />
  ) : (
    <DrawnPicture
      className={className}
      personId={personId}
      label={decorative ? undefined : `${name} has no profile image`}
    />
  );
}

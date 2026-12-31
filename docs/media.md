# Media

One library holds every picture, video and font that the signage screens, the website and the announcements use. Staff find it in the app under Communication › Media (`/signage/media`). Not in it: the logo and other branding assets, pictures of PDF templates, timelapses and personal files such as profile photos.

## Folders

Folders keep the library in order and can lie inside each other. A file is in one folder or at the top level; moving it changes nothing for whatever uses it. Names are unique among the folders beside each other. Removing a folder keeps its files and folders: they move one level up. A folder that a screen shows cannot be removed (409 `media_in_use`).

A picture can have a short caption in German and English (`caption`, up to 80 characters each). It is meant to be read on the picture, unlike the description for people who cannot see it (`alt`), and does not appear on the website.

## Pictures from a folder

A slideshow on a screen shows a folder (`folderId`) or single pictures (`mediaIds`), and so do the project photos of a poster (`photoFolderId` or `photos`). A poster shows the caption of a picture from a folder as its big word; a picture without one appears without a word. A folder shows its pictures by name, the first 100; videos, fonts and the pictures of folders inside it are left out.

Publishing resolves the folder into the pictures it has at that moment. When they change afterwards (upload, move, delete, rename, a new caption), the displays whose current publication shows the folder get a new publication in the same transaction, which differs only in these pictures. Drafts that were not published yet stay drafts. Players load it like any other publication, so offline playback keeps working. The audit log records it as `signage_display.folder_updated`.

## Permissions

| To do                                                     | Needs                                                          |
| --------------------------------------------------------- | -------------------------------------------------------------- |
| See the library                                           | `website.read`, `signage.read` or `signage.override`           |
| Upload pictures                                           | `website.manage`, `signage.content.manage`, `signage.override` |
| Upload videos and fonts                                   | `signage.content.manage`                                       |
| Name, describe, move and delete files, manage folders     | `website.manage` or `signage.content.manage`                   |
| Change the pictures of a folder that a screen shows       | `signage.content.manage` (else 403 `media_folder_on_screens`)  |
| Change description, credit or licence of a public picture | `website.manage` and `website.publish`                         |

The library shows where each file is used. The names of screens, displays and templates appear only with `signage.read`, those of posts, colours and announcements only with `website.read`; without it the app shows only the kind of use. The name of the uploader needs `signage.read`.

## Files

- Pictures: PNG, JPEG or WebP up to 20 MiB, at most 8192 px per side and 40 megapixels. Metadata such as the place and the camera is removed on upload; only the orientation stays. Pictures uploaded to signage before the library existed keep their metadata in storage; it is removed whenever the app or the public website opens them.
- Videos: MP4 up to 200 MiB. Fonts: WOFF2 up to 2 MiB.
- A file in use cannot be deleted: 409 `media_in_use` lists where. A deleted file is gone for good. Deleting one that a display still plays although no screen uses it any more needs `signage.content.manage` (else 403 `media_on_screens`).
- `GET /media/{mediaId}/content?v=<sha256>` is cacheable for a year when `v` is the digest of the file, otherwise `no-store`.

The public website gets a picture only at `/public/website/images/{imageId}/{sha256}` and only while something public uses it; players only at `/signage/player/assets/{assetId}/{sha256}` and only while their publication or a current announcement shows it.

## Data

`media_items` (the former `signage_assets`, with the former `website_images` moved into it under their old ids) and `media_folders`, migration 00192; captions came with 00203. Bytes are in the files module. The code is in `backend/internal/media`; signage follows folders in `backend/internal/signage/folders.go`; the page and the shared dialog `PickDialog` are in `frontend/src/features/media`.

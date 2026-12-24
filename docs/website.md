# Public website

The public website is a separate application in its own repository. Core owns its content and serves it through a documented public API, so the website can be replaced without changing Core. Staff edit the content in the app under Website.

## Content

Texts are German with an optional English version. Without one the API returns `en: null` and the website shows the German text. Post bodies are Markdown; the website must not render raw HTML from them.

| Content  | Meaning                                                                                                                                                                                                                 |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Post     | A contribution with its own page. `publishedAt` null is a draft, a future moment a planned post that appears by itself.                                                                                                 |
| Notice   | Not a post: a banner with a short text beside it, on top of the news, for a period. The public API returns one, the active notice that started last.                                                                    |
| Device   | The description of a machine or workplace. It may stand for several machines; a machine belongs to at most one description.                                                                                             |
| Material | Groups (the sections of the material page), the material types in them, and per article whether it is shown and under which name. New material is never public by itself, unless its type is set to show every article. |
| Image    | PNG, JPEG or WebP up to 20 MiB, with description, credit and licence. Metadata such as the place is removed on upload; only the orientation stays.                                                                      |
| Colour   | Fills the banner of a post or notice without a banner image. Its default image is the cover of posts that have none.                                                                                                    |

A new post or notice without a chosen colour gets a random one that differs from the newest entry's. At least one colour always exists. Images and colours in use cannot be deleted (409 `website_in_use` lists where).

## Permissions

| Permission        | Allows                                                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `website.read`    | See the Website area, drafts included                                                                                                       |
| `website.manage`  | Create, edit and delete drafts, upload and describe images                                                                                  |
| `website.publish` | Together with `website.manage`: change anything that is or becomes public. A planned post counts as public. Colours and material always do. |

## Public API

`/public/website/*` needs no session and is limited per client address.

| Operation                                       | Returns                                                                                              |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /public/website/news`                      | The current notice and the published posts, newest first (`limit`, `offset`, `total`)                |
| `GET /public/website/posts/{slug}`              | One published post                                                                                   |
| `GET /public/website/material`                  | The groups with what is in them; articles that look the same to a visitor are one entry              |
| `GET /public/website/devices`                   | The published devices                                                                                |
| `GET /public/website/machines`                  | State, progress and remaining minutes of machines whose published device shows its live state        |
| `GET /public/website/calendar`                  | Breaks, public holidays and public events of up to 400 days                                          |
| `GET /public/website/images/{imageId}/{sha256}` | The bytes of an image that something public uses; the address changes with the content, so it caches |

Open days come from the existing `GET /public/open-days`.

The API is stable for the website: fields are added, not renamed or removed. It never returns quantities, prices, manufacturers, storage places, jobs or names of people. Machines whose running job was hidden from signage are left out. Everything not public answers 404, like something that does not exist.

An article is shown under its name for the website, else its colour, else its name in the inventory. Names the inventory builds itself contain the manufacturer; then the material type is shown. A manufacturer that staff typed into a colour or a website name is not recognised.

## Data

Tables `website_*` (migration `00170_website.sql`). They name nobody; who changed what is in the audit log, with field names only. Image bytes are in the files module.

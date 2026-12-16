// 🖼️ Other galleries stock can be sent to (0032). Not Rital branches: they only appear in ➡️ Send out.
export const GALLERIES = [
  { id: 'taha_kassem', name: 'Gallery Taha Kassem' },
  { id: 'asia', name: 'Gallery Asia' },
] as const;
export type GalleryId = (typeof GALLERIES)[number]['id'];
export function galleryName(id: string | null | undefined) {
  return GALLERIES.find((g) => g.id === id)?.name ?? id ?? '';
}

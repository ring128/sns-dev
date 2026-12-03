import { randomUUID } from 'node:crypto'
import { prisma } from './prisma.js'

export async function getViewer(userId: string) {
  const profile = await prisma.profile.upsert({
    where: { userId },
    create: { userId, handle: `user_${randomUUID().replaceAll('-', '').slice(0, 16)}` },
    update: {},
    include: { user: true },
  })
  return {
    id: userId,
    name: profile.user.name,
    handle: profile.handle,
    image: profile.avatar ?? profile.user.image,
    bio: profile.bio,
    details: profile.details,
    detailImage: profile.detailImage,
    theme: profile.theme,
    backgroundColor: profile.backgroundColor,
    fontSizeLevel: profile.fontSizeLevel,
  }
}

export function validImage(value: string | null | undefined) {
  if (value == null) return true
  return (
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value) &&
    value.length <= 950_000
  )
}

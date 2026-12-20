// Vercel Blob på gratis-planen sætter hele lageret på pause, når det kommer over 1 GB (1.000.000.000 bytes),
// og så kan intet læses eller skrives. Derfor stoppes uploads et godt stykke før.
export const STORAGE_LIMIT = 900 * 1024 * 1024; // 900 MB, som siden viser det (ca. 944 mio. bytes)

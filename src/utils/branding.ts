export const BRAND_NAME = 'SourceTrace';
export const BRAND_TAGLINE = 'Plagiarism, AI & Grammar Intelligence';
export const DEVELOPER_CREDIT = 'Design and Developed by Antosh Madappa Dyade';

export function getCopyrightNotice(brandName: string = BRAND_NAME): string {
  const year = new Date().getFullYear();
  return `© ${year} ${brandName}. All Rights Reserved. ${DEVELOPER_CREDIT}.`;
}

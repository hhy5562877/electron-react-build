export const designs = {
  skyline: ['云境', '自然', '#0864df', 24, 360],
  orbit: ['星轨', '科幻', '#6250dd', 24, 360],
  tide: ['潮汐', '自然', '#007773', 10, 360],
  journey: ['旅途', '插画', '#bf4023', 24, 517],
  origin: ['原点', '极简', '#181b20', 24, 360],
  afternoon: ['午后', '插画', '#b64928', 10, 517],
  cascade: ['流光', '自然', '#006b8c', 8, 490],
  valley: ['幽谷', '自然', '#176858', 24, 490],
  summit: ['峰境', '自然', '#9e462c', 8, 490],
  navigator: ['领航', '商务', '#0058cc', 6, 490],
  classic: ['标准', '商务', '#0054ac', 4, 360],
  pure: ['凝白', '极简', '#6d4697', 10, 360],
  breeze: ['轻语', '极简', '#11676b', 8, 360],
  connect: ['协作', '商务', '#284ccc', 8, 517],
} as const
export type Design = keyof typeof designs
export const designIds = Object.keys(designs) as Design[]
export const categories = [...new Set(Object.values(designs).map(([, category]) => category))]

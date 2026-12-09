import type {Page} from '@playwright/test'
export async function pdfOption(page:Page,name:string){await page.getByRole('button',{name:'PDF 阅读选项',exact:true}).click();await page.getByRole('menuitem',{name,exact:true}).click()}

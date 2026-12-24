/** 在 app.whenReady() 后调用。未完成时下次启动会再次显示。 */
export function showOnboarding(): Promise<'skipped' | 'dismissed' | 'completed'>

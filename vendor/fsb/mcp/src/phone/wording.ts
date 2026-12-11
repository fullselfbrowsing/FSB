export function phoneDisconnectedWording(code: string): { code: string; text: string } {
  if (code === 'extension_not_connected') {
    return {
      code: 'extension_not_connected',
      text: 'The phone socket is not connected.',
    };
  }
  return { code, text: code };
}

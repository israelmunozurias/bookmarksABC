export const readResponsePrefix = async (response: Response, maxBytes: number): Promise<string> => {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let remaining = maxBytes;
  let text = '';
  try {
    while (remaining > 0) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, remaining);
      text += decoder.decode(chunk, { stream: true });
      remaining -= chunk.length;
    }
    return text + decoder.decode();
  } finally {
    if (remaining === 0) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
};

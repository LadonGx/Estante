import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PutFileRequest, PutFileResponse } from './put-file';

const put = vi.fn<(key: string, data: Blob) => Promise<void>>();

vi.mock('./opfs-file-store', () => ({
  OpfsFileStore: class {
    put = put;
  },
}));

const posted: PutFileResponse[] = [];
let send: (request: PutFileRequest) => void;

beforeEach(async () => {
  posted.length = 0;
  put.mockReset().mockResolvedValue(undefined);
  vi.spyOn(self, 'postMessage').mockImplementation((message: PutFileResponse) => {
    posted.push(message);
  });
  await import('./put-file.worker');
  send = (request) =>
    (self.onmessage as unknown as (event: { data: PutFileRequest }) => void)({ data: request });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const request = { key: 'covers/work-1', data: new Blob(['cover']) };

describe('put-file worker', () => {
  it('writes the blob and answers', async () => {
    send(request);

    await vi.waitFor(() => expect(posted).toEqual([{ ok: true }]));
    expect(put).toHaveBeenCalledWith(request.key, request.data);
  });

  it('answers a failure with the name of the error', async () => {
    put.mockRejectedValue(new DOMException('full', 'QuotaExceededError'));

    send(request);

    await vi.waitFor(() =>
      expect(posted).toEqual([{ ok: false, name: 'QuotaExceededError', message: 'full' }]),
    );
  });
});

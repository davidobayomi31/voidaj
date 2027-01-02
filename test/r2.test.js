// Cloudflare R2 storage ("the merge", Dec 18): the hand-written AWS
// Signature V4 must match AWS's own published example exactly.
import { describe, it, expect, afterEach } from 'vitest'
import { presignS3, startUpload, isStoredLink } from '../server/storage.js'

describe('R2 / S3 pre-signed links', () => {
  it('matches the AWS documentation example (GET, examplebucket, 2013-05-24)', () => {
    const url = presignS3({
      method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', region: 'us-east-1',
      accessKey: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      expires: 86400, now: new Date('2013-05-24T00:00:00Z'),
    })
    expect(url).toContain('X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404')
  })

  const keys = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL']
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
  afterEach(() => { for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] } })

  it('sends uploads straight to R2 when it is set up, and accepts those links', async () => {
    Object.assign(process.env, { R2_ACCOUNT_ID: 'acct123', R2_ACCESS_KEY_ID: 'AKTEST', R2_SECRET_ACCESS_KEY: 'secret', R2_BUCKET: 'media', R2_PUBLIC_URL: 'https://media.example.test/' })
    const up = await startUpload({ type: 'image/jpeg', size: 1000, folder: 'posts' })
    expect(up.mode).toBe('direct')
    expect(up.uploadUrl).toMatch(/^https:\/\/acct123\.r2\.cloudflarestorage\.com\/media\/posts\/[0-9a-f-]{36}\.jpg\?X-Amz-Algorithm=AWS4-HMAC-SHA256&/)
    expect(up.src).toMatch(/^https:\/\/media\.example\.test\/posts\/[0-9a-f-]{36}\.jpg$/)
    expect(isStoredLink(up.src)).toBe(true)
    // The file's type and size are part of the signature, so R2 can't be handed
    // a web page, or more than was asked for.
    expect(up.uploadUrl).toContain('X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost')
    expect(isStoredLink('https://evil.example/posts/x.jpg')).toBe(false)
  })
})

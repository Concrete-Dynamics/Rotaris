## Recording proxy test received 431 for a closed upstream

On 2026-12-20, pnpm check on Linux at 6384d4c3c with Node 24.18.0 received HTTP 431 where the closed-upstream test expected 502. The other 10,359 tests passed and 59 were skipped. Rerunning the file alone passed all 26 tests in 4.64 seconds. The test releases a port before using it as an unavailable upstream. Whether the port was reused is unknown.

## Specs

Test reliability. No product requirement violation established.

## Relevant files

- [model-traffic.test.ts](../../apps/desktop/scripts/lib/model-traffic.test.ts#L684) sets up the closed upstream and checks the response.

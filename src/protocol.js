// Communication contract. Do not change URLs, paths, poll period, or payload shapes.
const ip = '172.16.49.21';
const port = 8000;

const link = 'http://' + ip + ':' + port.toString();
export const backendGetUrl = (typeof window !== 'undefined')
    ? '/data'
    : 'http://0.0.0.0:5501/data';
// Verander tweede '/' naar backend doel
export const backendPostUrls = [link + '/post', '/post'];
export const POLL_MS = 1000;

let AllowPOST = true;

export function postToBackends(payload) {
    if (!AllowPOST) {
        console.log('[POST] Uitgeschakeld, payload niet verstuurd:', payload);
        return;
    }

    backendPostUrls.forEach(url => {
        console.log('[POST] Versturen naar', url, 'payload:', payload);
        fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }).catch(error => console.warn('POST mislukt:', url, error));
    });
}

export function vehicleWaitingPayload(zoneId, withTimestamp) {
    const payload = {
        messages: [{ type: 'vehicleWaiting', message: { id: zoneId } }]
    };
    if (withTimestamp) {
        payload.timestamp = new Date().toISOString();
    }
    return payload;
}

export function trainApproachPayload(expectedArrival) {
    return {
        messages: [
            {
                type: 'trainApproach',
                message: {
                    id: 'train-1',
                    expectedArrival
                }
            }
        ],
        timestamp: new Date().toISOString()
    };
}

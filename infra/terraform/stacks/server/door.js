// Runs in CloudFront before each request. Terraform writes the list of addresses in its place.
var ALLOWED = /*ALLOWED*/ [];
// Where the address is the one of VS Code, no path is changed.
var IS_PORTAL = true;

function number(ip) {
  var parts = ip.split('.');
  if (parts.length !== 4) return null;
  var total = 0;
  for (var i = 0; i < 4; i++) {
    if (!/^\d{1,3}$/.test(parts[i]) || Number(parts[i]) > 255) return null;
    total = total * 256 + Number(parts[i]);
  }
  return total;
}

function isAllowed(ip) {
  var here = number(ip);
  if (here === null) return false;
  return ALLOWED.some(function (network) {
    var parts = network.split('/');
    var size = Math.pow(2, 32 - Number(parts[1]));
    return Math.floor(here / size) === Math.floor(number(parts[0]) / size);
  });
}

function handler(event) {
  var request = event.request;
  if (!isAllowed(event.viewer.ip)) {
    return {
      statusCode: 403,
      statusDescription: 'Forbidden',
      headers: { 'content-type': { value: 'text/plain; charset=utf-8' } },
      body: 'Nexus opens only from authorised networks.',
    };
  }
  if (!IS_PORTAL) return request;
  // The portal is one page: any address that is not a file nor the API gives that page.
  var last = request.uri.split('/').pop();
  if (request.uri.indexOf('/api/') !== 0 && last.indexOf('.') === -1) request.uri = '/index.html';
  return request;
}

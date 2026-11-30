(function (root) {
  "use strict";

  var PBKDF2_ITERATIONS = 100000;
  var FALLBACK_ITERATIONS = 5000;

  var SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function rightRotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
  }

  function stringToUtf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str);
    }
    var utf8 = unescape(encodeURIComponent(str));
    var bytes = new Uint8Array(utf8.length);
    for (var i = 0; i < utf8.length; i += 1) {
      bytes[i] = utf8.charCodeAt(i);
    }
    return bytes;
  }

  function bytesToHex(bytes) {
    var hex = "";
    for (var i = 0; i < bytes.length; i += 1) {
      var b = bytes[i].toString(16);
      hex += b.length === 1 ? "0" + b : b;
    }
    return hex;
  }

  function hexToBytes(hex) {
    var bytes = new Uint8Array(hex.length / 2);
    for (var i = 0; i < bytes.length; i += 1) {
      bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return bytes;
  }

  /**
   * Pure-JS FIPS 180-4 SHA-256 fallback when crypto.subtle is unavailable
   * (for example, strict browser contexts over file:// URLs).
   */
  function sha256Bytes(inputBytes) {
    var h0 = 0x6a09e667;
    var h1 = 0xbb67ae85;
    var h2 = 0x3c6ef372;
    var h3 = 0xa54ff53a;
    var h4 = 0x510e527f;
    var h5 = 0x9b05688c;
    var h6 = 0x1f83d9ab;
    var h7 = 0x5be0cd19;

    var bitLen = inputBytes.length * 8;
    var paddedLen = Math.ceil((inputBytes.length + 9) / 64) * 64;
    var padded = new Uint8Array(paddedLen);
    padded.set(inputBytes);
    padded[inputBytes.length] = 0x80;

    var highBits = Math.floor(bitLen / 0x100000000);
    var lowBits = bitLen >>> 0;
    padded[paddedLen - 8] = (highBits >>> 24) & 0xff;
    padded[paddedLen - 7] = (highBits >>> 16) & 0xff;
    padded[paddedLen - 6] = (highBits >>> 8) & 0xff;
    padded[paddedLen - 5] = highBits & 0xff;
    padded[paddedLen - 4] = (lowBits >>> 24) & 0xff;
    padded[paddedLen - 3] = (lowBits >>> 16) & 0xff;
    padded[paddedLen - 2] = (lowBits >>> 8) & 0xff;
    padded[paddedLen - 1] = lowBits & 0xff;

    var w = new Int32Array(64);
    for (var offset = 0; offset < paddedLen; offset += 64) {
      for (var i = 0; i < 16; i += 1) {
        var idx = offset + i * 4;
        w[i] =
          (padded[idx] << 24) |
          (padded[idx + 1] << 16) |
          (padded[idx + 2] << 8) |
          padded[idx + 3];
      }
      for (var j = 16; j < 64; j += 1) {
        var s0 = rightRotate(w[j - 15], 7) ^ rightRotate(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        var s1 = rightRotate(w[j - 2], 17) ^ rightRotate(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
      }

      var a = h0;
      var b = h1;
      var c = h2;
      var d = h3;
      var e = h4;
      var f = h5;
      var g = h6;
      var h = h7;

      for (var r = 0; r < 64; r += 1) {
        var S1 = rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25);
        var ch = (e & f) ^ (~e & g);
        var temp1 = (h + S1 + ch + SHA256_K[r] + w[r]) | 0;
        var S0 = rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (S0 + maj) | 0;

        h = g;
        g = f;
        f = e;
        e = (d + temp1) | 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) | 0;
      }

      h0 = (h0 + a) | 0;
      h1 = (h1 + b) | 0;
      h2 = (h2 + c) | 0;
      h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0;
      h5 = (h5 + f) | 0;
      h6 = (h6 + g) | 0;
      h7 = (h7 + h) | 0;
    }

    var words = [h0, h1, h2, h3, h4, h5, h6, h7];
    var out = new Uint8Array(32);
    for (var k = 0; k < 8; k += 1) {
      out[k * 4] = (words[k] >>> 24) & 0xff;
      out[k * 4 + 1] = (words[k] >>> 16) & 0xff;
      out[k * 4 + 2] = (words[k] >>> 8) & 0xff;
      out[k * 4 + 3] = words[k] & 0xff;
    }
    return out;
  }

  function generateSaltHex(byteLength) {
    var bytes = new Uint8Array(byteLength);
    if (root.crypto && typeof root.crypto.getRandomValues === "function") {
      root.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < byteLength; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return bytesToHex(bytes);
  }

  async function derivePbkdf2Hex(password, saltHex, iterations) {
    var subtle = root.crypto && root.crypto.subtle;
    var keyMaterial = await subtle.importKey(
      "raw",
      stringToUtf8Bytes(password),
      { name: "PBKDF2" },
      false,
      ["deriveBits"]
    );
    var derivedBits = await subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: hexToBytes(saltHex),
        iterations: iterations,
        hash: "SHA-256"
      },
      keyMaterial,
      256
    );
    return bytesToHex(new Uint8Array(derivedBits));
  }

  function deriveIterSha256Hex(password, saltHex, iterations) {
    var combined = stringToUtf8Bytes(saltHex + ":" + password);
    var digest = sha256Bytes(combined);
    var saltBytes = hexToBytes(saltHex);
    for (var i = 1; i < iterations; i += 1) {
      var nextInput = new Uint8Array(digest.length + saltBytes.length);
      nextInput.set(digest, 0);
      nextInput.set(saltBytes, digest.length);
      digest = sha256Bytes(nextInput);
    }
    return bytesToHex(digest);
  }

  function constantTimeEqual(a, b) {
    if (typeof a !== "string" || typeof b !== "string") {
      return false;
    }
    var mismatch = a.length ^ b.length;
    var maxLen = Math.max(a.length, b.length);
    for (var i = 0; i < maxLen; i += 1) {
      var codeA = i < a.length ? a.charCodeAt(i) : 0;
      var codeB = i < b.length ? b.charCodeAt(i) : 0;
      mismatch |= codeA ^ codeB;
    }
    return mismatch === 0;
  }

  /**
   * Hash a password with a per-user random salt for local JS sample storage.
   * Never store plain text passwords.
   */
  async function hashPassword(password) {
    var saltHex = generateSaltHex(16);
    var subtle = root.crypto && root.crypto.subtle;
    if (subtle && typeof subtle.importKey === "function" && typeof subtle.deriveBits === "function") {
      try {
        var pbkdf2Hex = await derivePbkdf2Hex(password, saltHex, PBKDF2_ITERATIONS);
        return "pbkdf2-sha256$" + PBKDF2_ITERATIONS + "$" + saltHex + "$" + pbkdf2Hex;
      } catch (_err) {
        // Fall through to pure-JS iterated SHA-256 if subtle rejects on local origins.
      }
    }
    var fallbackHex = deriveIterSha256Hex(password, saltHex, FALLBACK_ITERATIONS);
    return "iter-sha256$" + FALLBACK_ITERATIONS + "$" + saltHex + "$" + fallbackHex;
  }

  /**
   * Verify a candidate password against a stored Password_Hash string.
   */
  async function verifyPassword(password, storedHash) {
    if (!password || typeof storedHash !== "string") {
      return false;
    }
    var parts = storedHash.split("$");
    if (parts.length !== 4) {
      return false;
    }
    var algorithm = parts[0];
    var iterations = parseInt(parts[1], 10);
    var saltHex = parts[2];
    var expectedHex = parts[3];

    if (!iterations || !saltHex || !expectedHex) {
      return false;
    }

    if (algorithm === "pbkdf2-sha256") {
      var subtle = root.crypto && root.crypto.subtle;
      if (!subtle) {
        return false;
      }
      var candidatePbkdf2 = await derivePbkdf2Hex(password, saltHex, iterations);
      return constantTimeEqual(candidatePbkdf2, expectedHex);
    }

    if (algorithm === "iter-sha256") {
      var candidateIter = deriveIterSha256Hex(password, saltHex, iterations);
      return constantTimeEqual(candidateIter, expectedHex);
    }

    return false;
  }

  var HMSCrypto = {
    hashPassword: hashPassword,
    verifyPassword: verifyPassword,
    _sha256Hex: function (text) {
      return bytesToHex(sha256Bytes(stringToUtf8Bytes(text)));
    }
  };

  root.HMSCrypto = HMSCrypto;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = HMSCrypto;
  }
})(typeof window !== "undefined" ? window : globalThis);

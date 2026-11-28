/* La Grande Encyclopédie, 1st edition, 1886–1902 — companion site.
   Follows the companion-site app.js pattern (same
   article machinery, same data shape): data/la-grande-encyclopedie/<letter>.json
   is a dict key -> [{h, c}] (paragraph HTML), and words.json is a sorted
   list of [key, display, volume, page]. The text is the French original;
   no plates in this edition. Routing is by hash: #/article/<key>,
   #/letter/<letter>, #/about, #/ (home). */
(function () {
  "use strict";

  // BUILD_V is replaced with the deploy timestamp by deploy-site.py, so
  // every deploy gives the data files a fresh URL and browsers cannot keep
  // serving the previous deploy's cached JSON.
  var BUILD_V = "20261128025737";
  function bust(u) { return u + "?v=" + BUILD_V; }

  var SLUG = "la-grande-encyclopedie";

  var main = document.getElementById("main");
  var searchBox = document.getElementById("search-box");
  var searchForm = document.getElementById("search-form");
  var suggestionsBox = document.getElementById("suggestions");
  var lettersNav = document.getElementById("letters");

  function esc(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normalize(q) {
    return q.trim().toLowerCase().replace(/['\u2019]/g, "'");
  }

  function firstLetter(word) {
    var c = (word || "#").charAt(0).toLowerCase();
    return (c >= "a" && c <= "z") ? c : "#";
  }

  var CHAMB = {
    "la-grande-encyclopedie": {
      title: "La Grande Encyclopédie",
      years: "1886–1902",
      dir: "data/la-grande-encyclopedie",
      count: "138,929 articles",
      exactPages: true,
      note: "La Grande encyclopédie : inventaire raisonné des sciences, des lettres et des arts, 1st edition, Paris: H. Lamirault, 1886–1902, 31 volumes, scanned from the printed books and cleaned up word by word. General secretaries: vols. 1–18 F. Camille Dreyfus; vols. 19–31 André Berthelot. Vols. 23–31 published by the Société anonyme de La Grande encyclopédie. Article page numbers are the exact printed folios, checked against the printed pages. Folios restart at 1 in each volume (each volume is paginated separately); vol. 28 runs to folio 1256 and vol. 31 to 1344, the rest to about 1200."
    }
  };

  function workFor(slug) {
    return CHAMB[slug];
  }

  var britWordsCache = {};    // slug -> [[key, display, volume, page], ...]
  var britWordsPromise = {};  // slug -> promise
  var britLetterCache = {};   // slug -> {letter -> {key: [{h, c}, ...]}}

  // French keys: transliterate accents to ASCII before stripping,
  // exactly as the site-data build does (É->E, Ç->C, Œ->OE, Æ->AE, ...),
  // so a typed "École" finds key "ecole" and "Œuvre" finds "oeuvre".
  function britKey(q) {
    return (q || "").trim().toLowerCase()
      .replace(/œ/g, "oe").replace(/æ/g, "ae")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "");
  }

  function britRoman(n) {
    n = +n;
    if (!n || n < 1) return String(n);
    var table = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
    var out = "";
    var rest = n;
    while (rest >= 10) { out += "X"; rest -= 10; }
    table.forEach(function (pair) {
      while (rest >= pair[0]) { out += pair[1]; rest -= pair[0]; }
    });
    return out;
  }

  function loadBritWords(slug) {
    if (!britWordsPromise[slug]) {
      britWordsPromise[slug] = fetch(bust(workFor(slug).dir + "/words.json"))
        .then(function (r) {
          if (!r.ok) throw new Error(slug + " words.json failed: " + r.status);
          return r.json();
        })
        .then(function (data) { britWordsCache[slug] = data; return data; });
    }
    return britWordsPromise[slug];
  }

  // Letter C is sharded (c.json + c2.json): GitHub's APIs refuse a
  // single 49 MB file, so the build splits any letter file over 40 MB.
  // The shards merge here, so the letter still behaves as one dict.
  var LETTER_SHARDS = { "c": ["c.json", "c2.json"] };

  function loadBritLetter(slug, letter) {
    letter = (letter || "#").toLowerCase();
    britLetterCache[slug] = britLetterCache[slug] || {};
    if (britLetterCache[slug][letter]) return Promise.resolve(britLetterCache[slug][letter]);
    var files = LETTER_SHARDS[letter] || [letter + ".json"];
    return Promise.all(files.map(function (file) {
      return fetch(bust(workFor(slug).dir + "/" + file))
        .then(function (r) {
          if (!r.ok) throw new Error(slug + " letter " + file + " failed: " + r.status);
          return r.json();
        });
    })).then(function (parts) {
      var merged = {};
      parts.forEach(function (part) {
        Object.keys(part).forEach(function (k) { merged[k] = part[k]; });
      });
      britLetterCache[slug][letter] = merged;
      return merged;
    });
  }

  // Binary search over the sorted words index; returns the first index of
  // the key, or -1 when the key is absent.
  function findBritArticle(slug, q) {
    var index = britWordsCache[slug];
    if (!index) return -1;
    var lo = 0, hi = index.length - 1, found = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      var w = index[mid][0];
      if (w === q) { found = mid; hi = mid - 1; }
      else if (w < q) lo = mid + 1;
      else hi = mid - 1;
    }
    return found;
  }

  function britEntriesFor(slug, q) {
    var index = britWordsCache[slug];
    if (!index) return [];
    var out = [];
    for (var i = 0; i < index.length; i++) {
      if (index[i][0] === q) out.push(index[i]);
    }
    return out;
  }

  function britSuggestionsFor(slug, q, limit) {
    var index = britWordsCache[slug];
    if (!index || !q) return [];
    var out = [];
    var i, w;
    for (i = 0; i < index.length && out.length < limit; i++) {
      w = index[i][0];
      if (w.indexOf(q) === 0 && out.indexOf(index[i]) === -1) out.push(index[i]);
    }
    if (out.length < limit) {
      for (i = 0; i < index.length && out.length < limit; i++) {
        w = index[i][0];
        if (w.indexOf(q) > 0 && out.indexOf(index[i]) === -1) out.push(index[i]);
      }
    }
    return out;
  }

  function dictLettersHtml(slug) {
    var html = "";
    for (var i = 0; i < 26; i++) {
      var letter = String.fromCharCode(97 + i);
      html += '<a href="#/' + slug + "/letter/" + letter + '">' + letter.toUpperCase() + "</a>";
    }
    return html;
  }

  function hideSuggestions() {
    suggestionsBox.hidden = true;
    suggestionsBox.innerHTML = "";
  }

  function showSuggestions(q) {
    var list = britSuggestionsFor(SLUG, britKey(q), 8);
    if (!list.length) { hideSuggestions(); return; }
    suggestionsBox.innerHTML = list.map(function (pair) {
      return '<a href="#/' + SLUG + '/article/' + encodeURIComponent(pair[0]) + '">' + esc(pair[1]) + "</a>";
    }).join("");
    suggestionsBox.hidden = false;
  }

  function renderBritHome(slug) {
    var d = workFor(slug);
    main.innerHTML = '<p class="loading">Loading ' + esc(d.title) + "&hellip;</p>";
    loadBritWords(slug).then(function () {
      var platesLine = "";
      var html = '<section class="bible"><h2>' + esc(d.title) + " (" + d.years + ")</h2>" +
        "<p>" + esc(d.count) + ". " + esc(d.note) + "</p>" + platesLine +
        "<p>Le texte est l'original français de la 1<sup>re</sup> édition (1886–1902). " +
        "The text is the French original of the 1st edition (1886–1902); an English translation is to come. " +
        "The plates — maps, portraits and full-page pictures — are a separate later job and are not in this edition.</p>" +
        '<form id="brit-search-form" autocomplete="off">' +
        '<label class="visually-hidden" for="brit-search-box">Look up an article</label>' +
        '<input id="brit-search-box" type="search" placeholder="Look up an article&hellip; e.g. Paris, Napoléon, École" aria-label="Look up an article">' +
        "<button type=\"submit\">Look up</button>" +
        "</form>" +
        '<nav class="letters" aria-label="Browse by letter">' + dictLettersHtml(slug) + "</nav>" +
        '<p class="random"><button type="button" id="brit-random-article">Show me a random article</button></p>' +
        '<p><a href="https://llkwildcatt.github.io/webster-1828-dictionary/">&larr; Webster\'s 1828 Dictionary (main site)</a></p>' +
        "</section>";
      main.innerHTML = html;
      document.title = d.title + " (" + d.years + ")";
      var form = document.getElementById("brit-search-form");
      if (form) form.addEventListener("submit", function (e) {
        e.preventDefault();
        var q = britKey(document.getElementById("brit-search-box").value);
        if (q) location.hash = "#/" + slug + "/article/" + encodeURIComponent(q);
      });
      var btn = document.getElementById("brit-random-article");
      if (btn) btn.addEventListener("click", function () {
        var index = britWordsCache[slug];
        var pair = index[Math.floor(Math.random() * index.length)];
        location.hash = "#/" + slug + "/article/" + encodeURIComponent(pair[0]);
      });
    }).catch(function () {
      main.innerHTML = '<p class="error">Could not load that book. Please try again.</p>';
    });
  }

  function renderBritLetter(slug, letter) {
    var d = workFor(slug);
    main.innerHTML = '<p class="loading">Loading articles beginning with ' + esc(letter.toUpperCase()) + "&hellip;</p>";
    loadBritLetter(slug, letter).then(function (entries) {
      var keys = Object.keys(entries).sort(function (a, b) { return a.localeCompare(b); });
      var html = '<section class="browse"><h2>' + esc(d.title) + " &mdash; articles beginning with " + esc(letter.toUpperCase()) + "</h2>";
      html += "<p>" + keys.length.toLocaleString() + " articles.</p>";
      html += '<ul class="wordlist">';
      keys.forEach(function (w) {
        html += '<li><a href="#/' + slug + "/article/" + encodeURIComponent(w) + '">' + esc(entries[w][0].h) + "</a></li>";
      });
      html += "</ul>";
      html += '<p><a href="#/' + slug + '/">&larr; ' + esc(d.title) + "</a></p></section>";
      main.innerHTML = html;
      document.title = d.title + " — " + letter.toUpperCase();
    }).catch(function () {
      main.innerHTML = '<p class="error">Could not load that letter. Please try again.</p>';
    });
  }

  function renderBritNotFound(slug, q) {
    var d = workFor(slug);
    var list = britSuggestionsFor(slug, q, 8);
    var html = '<section class="notfound"><h2>No article for &ldquo;' + esc(q) + "&rdquo; in " + esc(d.title) + "</h2>";
    if (list.length) {
      html += "<p>Did you mean one of these?</p><ul>";
      list.forEach(function (pair) {
        html += '<li><a href="#/' + slug + "/article/" + encodeURIComponent(pair[0]) + '">' + esc(pair[1]) + "</a></li>";
      });
      html += "</ul>";
    } else {
      html += "<p>Try another spelling, or browse by letter above.</p>";
    }
    html += '<p><a href="#/' + slug + '/">&larr; Back to ' + esc(d.title) + "</a></p></section>";
    main.innerHTML = html;
  }

  function renderBritArticle(slug, key) {
    var d = workFor(slug);
    main.innerHTML = '<p class="loading">Loading &ldquo;' + esc(key) + "&rdquo;&hellip;</p>";
    loadBritWords(slug).then(function () {
      var idx = findBritArticle(slug, key);
      if (idx < 0) { renderBritNotFound(slug, key); return; }
      return loadBritLetter(slug, firstLetter(key)).then(function (entries) {
        var list = entries[key];
        if (!list || !list.length) { renderBritNotFound(slug, key); return; }
        var index = britWordsCache[slug];
        // words.json entries for this key, in the same order as the
        // letter-file list, carry each article's volume and page.
        var meta = britEntriesFor(slug, key);
        var prev = idx > 0 ? index[idx - 1] : null;
        var next = idx + list.length < index.length ? index[idx + list.length] : null;
        var html = '<article class="entry"><h2>' + esc(list[0].h) + "</h2>";
        list.forEach(function (entry, i) {
          var m = meta[i];
          if (m && m[3] != null) {
            html += '<p class="article-meta">Volume ' + britRoman(m[2]) + " &middot; page " + m[3] + "</p>";
          } else if (m) {
            html += '<p class="article-meta">Volume ' + britRoman(m[2]) + "</p>";
          }
          html += '<div class="definition">' + entry.c + "</div>";
        });
        html += '<nav class="wordnav" aria-label="Previous and next articles"><span>';
        if (prev) html += '&larr; <a href="#/' + slug + "/article/" + encodeURIComponent(prev[0]) + '">' + esc(prev[1]) + "</a>";
        html += "</span><span>";
        if (next) html += '<a href="#/' + slug + "/article/" + encodeURIComponent(next[0]) + '">' + esc(next[1]) + "</a> &rarr;";
        html += "</span></nav>";
        html += '<p><a href="#/' + slug + '/">&larr; ' + esc(d.title) + "</a></p></article>";
        main.innerHTML = html;
        document.title = list[0].h + " — " + d.title;
      });
    }).catch(function () {
      main.innerHTML = '<p class="error">Could not load that article. Please try again.</p>';
    });
  }

  function renderAbout() {
    main.innerHTML =
      '<section class="about">' +
      "<h2>About this site</h2>" +
      "<p><i>La Grande Encyclopédie</i> — <i>inventaire raisonné des sciences, des lettres et des arts</i>, " +
      "1st edition, Paris: H. Lamirault, 1886–1902, 31 volumes. General secretaries: vols. 1–18 F. Camille Dreyfus; " +
      "vols. 19–31 André Berthelot. Vols. 23–31 published by the Société anonyme de La Grande encyclopédie. " +
      "The book is in the public domain, so anyone may read it, " +
      "share it, and build on it. This site is free for everyone.</p>" +
      "<h2>Le texte — The text</h2>" +
      "<p>Le texte est l'original français de la 1<sup>re</sup> édition (1886–1902). " +
      "The text is the French original of the 1st edition; an English translation is to come. " +
      "The 138,929 articles were scanned from the printed books and cleaned up word by word, checked against " +
      "other uploaded copies of the same edition (Internet Archive lagrandeencyclopNNdref, primary; Michigan mirrors " +
      "agf6662.NNNN.001.umich.edu) and against the printed page images. Article page numbers are the exact printed " +
      "folios; folios restart at 1 in each volume. 46 entries the primary scan lacks were recovered from the Michigan " +
      "second copy, including VOSS (Gérard-Joseph) and CATACAUSTIQUE.</p>" +
      "<h2>The plates</h2>" +
      "<p>The plates — maps, portraits and full-page pictures — are a separate later job and are not in this edition. " +
      "This site carries the text only.</p>" +
      "<h2>Honest limits</h2>" +
      "<p>No English translation yet; translation is a separate decision. Plates are not included. " +
      "1,835 five-digit years and 582 two-glued-years are unfixed (each five-digit year needs its own page-image check). " +
      "YABLONOVYI 'p. 99' is probable, not certain. 9 vol. 31 sub-entries live inside primary entries, not split out as " +
      "standalone entries (their content is present in the text). Proofread coverage is partial everywhere. " +
      "Open digit discrepancies: vol. 17 Marne FONTAINE '190 hab.' vs Michigan '196 hab.'; vol. 30 STRAUSS visible garbles " +
      "noted, not verified; VOSS Johann-Heinrich 'Nuits' translation year — Michigan 1785 vs primary 1783 (Michigan kept). " +
      "The book's own errors are kept as printed (e.g. MAIORESCU '(Filus)'); the encyclopaedia is a historic record — " +
      "nothing was dropped or corrected because the writer was judged wrong. " +
      "The checking was done by Larry Kendrick and Harlan Stephen Kendrick.</p>" +
      "<h2>The main site</h2>" +
      "<p>This is a companion site to <a href=\"https://llkwildcatt.github.io/webster-1828-dictionary/\">Webster's 1828 Dictionary</a>, " +
      "which carries Webster's 1828, Black's Law 1st and 2nd editions, Webster's 1844 and 1913, the whole King James Bible, " +
      "the founding documents, and the other encyclopaedias and dictionaries cleaned up the same way.</p>" +
      "</section>";
    document.title = "About — La Grande Encyclopédie, 1886–1902";
  }

  function route() {
    var hash = location.hash || "#/";
    var parts = hash.replace(/^#\/?/, "").split("/");
    var kind = parts[0] || "";
    if (kind === SLUG) {
      if (parts[1] === "article" && parts[2]) {
        renderBritArticle(SLUG, britKey(decodeURIComponent(parts[2])));
      } else if (parts[1] === "letter" && parts[2]) {
        renderBritLetter(SLUG, parts[2].toLowerCase());
      } else {
        renderBritHome(SLUG);
      }
    } else if (kind === "about") {
      renderAbout();
    } else {
      renderBritHome(SLUG);
    }
    window.scrollTo(0, 0);
  }

  // Letter navigation (header): browse La Grande's articles by letter.
  (function buildLetters() {
    var html = "";
    for (var i = 0; i < 26; i++) {
      var letter = String.fromCharCode(97 + i);
      html += '<a href="#/' + SLUG + "/letter/" + letter + '">' + letter.toUpperCase() + "</a>";
    }
    lettersNav.innerHTML = html;
  })();

  searchForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var q = britKey(searchBox.value);
    if (q) location.hash = "#/" + SLUG + "/article/" + encodeURIComponent(q);
  });

  searchBox.addEventListener("input", function () {
    var q = searchBox.value;
    if (q.trim().length < 2) { hideSuggestions(); return; }
    loadBritWords(SLUG).then(function () { showSuggestions(q); }).catch(function () {});
  });

  searchBox.addEventListener("blur", function () {
    setTimeout(hideSuggestions, 200);
  });

  searchBox.addEventListener("focus", function () {
    if (searchBox.value.trim().length >= 2) {
      loadBritWords(SLUG).then(function () { showSuggestions(searchBox.value); }).catch(function () {});
    }
  });

  window.addEventListener("hashchange", function () {
    hideSuggestions();
    route();
  });

  loadBritWords(SLUG).catch(function () {
    main.innerHTML = '<p class="error">The book data could not be loaded. Please check your connection and try again.</p>';
  });
  route();
})();

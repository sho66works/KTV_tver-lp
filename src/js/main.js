// ===== スライダーの前後ボタン =====
document.querySelectorAll('.slide').forEach((slide) => {
  const list = slide.querySelector('.slide__list');

  const move = (dir) => {
    const page = Math.max(list.clientWidth * 0.85, 240); // 表示幅の85%（最低240px）
    const atStart = list.scrollLeft <= 4;
    const atEnd = list.scrollLeft + list.clientWidth >= list.scrollWidth - 4;

    if (dir > 0 && atEnd) list.scrollTo({ left: 0 });                     // 最後 → 先頭へ
    else if (dir < 0 && atStart) list.scrollTo({ left: list.scrollWidth }); // 先頭 → 最後へ
    else list.scrollBy({ left: dir * page });
  };

  slide.querySelector('.slide__btn--prev').addEventListener('click', () => move(-1));
  slide.querySelector('.slide__btn--next').addEventListener('click', () => move(1));
});

// ===== もっと見る =====
document.querySelectorAll('.card__more').forEach((btn) => {
  const desc = document.getElementById(btn.getAttribute('aria-controls'));

  // 2行に収まっていればボタンを隠す
  const check = () => {
    if (desc.classList.contains('is-open')) return;
    btn.hidden = desc.scrollHeight <= desc.clientHeight + 1;
  };

  btn.addEventListener('click', () => {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', String(open));
    btn.textContent = open ? '閉じる' : 'もっと見る';
    desc.classList.toggle('is-open', open);
  });

  new ResizeObserver(check).observe(desc);
  document.fonts.ready.then(check); // Webフォント読み込み後に再判定
});

// ===== リンク先の日時切り替え =====
// data-schedule は「日時とURLの組」を日時順に並べたもの。日時になった行のURLに差し替える
(() => {
  let links = [...document.querySelectorAll('a[data-schedule]')]
    .map((a) => ({ a, rows: JSON.parse(a.dataset.schedule) }));
  if (!links.length) return;

  const update = () => {
    links = links.filter(({ a, rows }) => {
      let url;
      while (rows.length && Date.now() >= Date.parse(rows[0].from)) url = rows.shift().url;
      if (url) {
        a.href = url;
        if (url.startsWith('#')) { // 仮のリンクは新しいタブにしない
          a.removeAttribute('target');
          a.removeAttribute('rel');
        } else {
          a.target = '_blank';
          a.rel = 'noopener';
        }
      }
      return rows.length; // 予定が残っているリンクだけ、続けて確認する
    });
    if (!links.length) clearInterval(timer);
  };

  // ページを開いたままでも切り替わるように、定期的に確認する
  const timer = setInterval(update, 15000);
  document.addEventListener('visibilitychange', update);
  update();
})();

// ===== ハンバーガーメニュー（狭い画面） =====
(() => {
  const nav = document.querySelector('.ktv-lp-nav');
  const btn = nav && nav.querySelector('.menu-btn');
  if (!btn) return;
  const area = document.getElementById(btn.getAttribute('aria-controls'));

  const setOpen = (open) => {
    nav.classList.toggle('is-open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'メニューを閉じる' : 'メニューを開く');
  };

  btn.addEventListener('click', () => setOpen(!nav.classList.contains('is-open')));

  // ロゴとサイト名を押したら閉じる
  const brand = nav.querySelector('.brand');
  if (brand) brand.addEventListener('click', () => setOpen(false));

  // メニューの項目・後ろの暗い部分を押したら閉じる
  area.addEventListener('click', (e) => {
    if (e.target === area || e.target.closest('a')) setOpen(false);
  });

  // Escキーで閉じる
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('is-open')) {
      setOpen(false);
      btn.focus();
    }
  });

  // 広い画面に戻ったら閉じた状態に戻す（CSSの $bp-sp と同じ幅）
  const sp = matchMedia('(max-width: 960px)');
  sp.addEventListener('change', () => setOpen(false));
})();

// ===== ナビの現在地 =====
// スクロール位置に合わせて、表示中のエリアのメニューに aria-current を付ける
(() => {
  const nav = document.querySelector('.ktv-lp-nav');
  if (!nav) return;
  const links = [...nav.querySelectorAll('.menu a')];
  // 飛び先のエリア（#top は対応する要素がないので null ＝ ページ先頭。ブラウザが先頭へ移動する）
  const targets = links.map((a) => document.getElementById(a.hash.slice(1)));

  // メニューを押したときは、押した項目を現在地として固定する
  // （ページの残りが短いと、飛び先の見出しがナビの下まで上がりきらないため）
  let clicked = null;

  const setCurrent = (index) => {
    links.forEach((a, i) => {
      if (i === index) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  };

  const update = () => {
    if (clicked !== null) return setCurrent(clicked);

    // 基準線：ナビのすぐ下。ページ内リンクで止まる位置（ナビの高さ＋16px）より少し下にする
    // 見出しがこの線より上に来たエリアを現在地とする
    const line = nav.offsetHeight + 40;
    let current = 0;
    targets.forEach((target, i) => {
      if (target && target.getBoundingClientRect().top <= line) current = i;
    });

    // ページの一番下まで来たら最後のエリアにする（最後のエリアは基準線まで届かないことがあるため）
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    if (atBottom) current = links.length - 1;

    setCurrent(current);
  };

  // ロゴとサイト名（ページ先頭へのリンク）は「ホーム」と同じ扱い
  const brand = nav.querySelector('.brand');
  if (brand) {
    brand.addEventListener('click', () => {
      clicked = 0;
      setCurrent(0);
    });
  }

  // 移動そのものは通常のページ内リンクに任せる（CSSの scroll-padding-top と scroll-behavior が効く）
  // ここでは押した項目を現在地にするだけ
  links.forEach((a, i) => {
    a.addEventListener('click', () => {
      clicked = i;
      setCurrent(i);
    });
  });

  // 自分でスクロールし始めたら固定を解除して、位置に合わせた表示に戻す
  const release = () => {
    if (clicked === null) return;
    clicked = null;
    update();
  };
  ['wheel', 'touchstart', 'keydown'].forEach((type) => {
    window.addEventListener(type, release, { passive: true });
  });

  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      update();
      ticking = false;
    });
  }, { passive: true });
  window.addEventListener('resize', update);
  update();
})();

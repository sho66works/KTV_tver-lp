const gulp    = require('gulp');
const notify  = require("gulp-notify");
const plumber = require("gulp-plumber");
const gulpSass = require('gulp-sass');
const dartSass = require('sass');
const sass = gulpSass(dartSass);
const pug     = require('gulp-pug');
const autoprefixer = require('gulp-autoprefixer').default;
const uglify  = require('gulp-uglify');
const browserSync = require('browser-sync');
const fs = require('fs');
const admin = require('./admin/server');

//setting : paths
const paths = {
  'root'    : './public_html/',
  'pug'     : './src/pug/**/*.pug',
  'pugPages': ['./src/pug/**/*.pug', '!./src/pug/**/_*.pug'],
  'html'    : './public_html/**/*.html',
  'htmlDist': './public_html/',
  'data'    : './src/data/items.json',
  'imgSrc'  : './src/images/**/*',
  'imgDist' : './public_html/images/',
  'cssSrc'  : './src/scss/**/*.scss',
  'cssDist'   : './public_html/css/',
  'jsSrc' : './src/js/**/*.js',
  'jsDist': './public_html/js/'
}

//gulpコマンドの省略
const { watch, series, task, src, dest, parallel } = require('gulp');

//Sass
task('sass', function () {
  return (
    src(paths.cssSrc, { sourcemaps: true })
      .pipe(plumber({ errorHandler: notify.onError("Error: <%= error.message %>") }))
      .pipe(sass({
        outputStyle: 'expanded'// Minifyするなら'compressed'
      }))
      .pipe(autoprefixer({
        overrideBrowserslist: ['last 2 versions', 'not dead', 'not ie <= 11'],
        cascade: false,
        grid: true
        }))
      .pipe(dest(paths.cssDist, { sourcemaps: '.' }))
  );
});

//Pug
task('pug', function () {
  // 作品データ。テンプレートの中で items・sliders として使える
  const { items, sliders } = JSON.parse(fs.readFileSync(paths.data, 'utf8'));
  return (
    src(paths.pugPages, { since: undefined })
      .pipe(plumber({ errorHandler: notify.onError("Error: <%= error.message %>") }))
      .pipe(pug({
        pretty: true,
        basedir: "./src/pug",
        locals: { items, sliders }
      }))
      .pipe(dest(paths.htmlDist))
  );
});

//JS Compress
task('js', function () {
  return (
    src(paths.jsSrc)
      .pipe(plumber())
      .pipe(uglify())
      .pipe(dest(paths.jsDist))
  );
});

// 画像（そのままコピー）
task('images', function () {
  return src(paths.imgSrc, { encoding: false }).pipe(dest(paths.imgDist));
});

// browser-sync
task('browser-sync', () => {
  return browserSync.init({
      server: {
          baseDir: paths.root,
          // 公開URLと同じ /tver-lp/ で public_html の中身を表示する
          routes: { '/tver-lp': paths.root }
      },
      port: 8080,
      startPath: '/tver-lp/',
      // 管理画面（このMacからだけ開ける。public_html には出力しない）
      middleware: [{ route: '/admin', handle: admin }],
      // 保存のたびに管理画面まで再読み込みされないようにする
      snippetOptions: { ignorePaths: ['admin', 'admin/**'] },
      reloadOnRestart: true
  }, (err, bs) => {
    if (!err) console.log(`管理画面：http://localhost:${bs.options.get('port')}/admin/`);
  });
});

// browser-sync reload
task('reload', (done) => {
  browserSync.reload();
  done();
});

//watch
task('watch', (done) => {
  watch([paths.cssSrc], series('sass', 'reload'));
  watch([paths.jsSrc], series('js', 'reload'));
  watch([paths.pug, paths.data], series('pug', 'reload'));
  watch([paths.imgSrc], series('images', 'reload'));
  done();
});

task('build', parallel('sass', 'pug', 'js', 'images'));
task('default', series('build', parallel('watch', 'browser-sync')));

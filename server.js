// server.js
const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const pLimit = require('p-limit').default;
const app = express();
const PORT = 3000;

app.get('/crawl', async (req, res) => {
    const page = parseInt(req.query.page) || 1;
    const numChapters = parseInt(req.query.num_chapters) || 20;
    const concurrencyBooks = 30;
    const concurrencyChapters = 30;

    const cateUrl = `https://yunqi.qq.com/cate/30013_${page}`;
    const limitBooks = pLimit(concurrencyBooks);
    const limitChapters = pLimit(concurrencyChapters);

    const resultJSON = {
        page,
        total_books: 0,
        results: []
    };

    try {
        // 1️⃣ Lấy danh sách 20 truyện
        const cateRes = await axios.get(cateUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://yunqi.qq.com/' }
        });
        const $ = cheerio.load(cateRes.data);
        const books = [];

        $('li[data-v-3628434a]').slice(0, 20).each((i, el) => {
            const book = $(el);
            let link = book.find('a').attr('href');
            if (link && link.startsWith('//')) link = 'https:' + link;

            const title = book.find('.book-title').text().trim();
            const img = book.find('.cover').css('background-image');
            let cover_image = '';
            if (img) {
                const match = img.match(/url\(["']?(.*?)["']?\)/);
                if (match) cover_image = match[1];
            }

            const genres = [];
            const type = book.find('.book-survey span.rect').first().text().trim();
            if (type) genres.push(type);

            books.push({ link, title, cover_image, genres });
        });

        resultJSON.total_books = books.length;

        // 2️⃣ Crawl từng truyện
        const bookPromises = books.map(b =>
            limitBooks(async () => {
                try {
                    const resBook = await axios.get(b.link, {
                        headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': cateUrl }
                    });
                    const $$ = cheerio.load(resBook.data);

                    const author = $$('a.author.book-info__author').text().trim();
                    const description = $$('.intro-content').text().trim();

                    // Crawl chương từ 1 đến numChapters đồng thời
                    const chapterPromises = Array.from({ length: numChapters }, (_, i) =>
                        limitChapters(async () => {
                            const ch = i + 1;
                            const chapterUrl = `${b.link.replace('/detail/', '/read/')}/${ch}`;
                            try {
                                const chapRes = await axios.get(chapterUrl, {
                                    headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': b.link }
                                });
                                const $$$ = cheerio.load(chapRes.data);

                                const chapterTitle = $$$('h1.chapter-title').text().trim();
                                const contentArr = [];
                                $$$('#article p').each((i, el) => contentArr.push($$$(el).text().trim()));
                                const content = contentArr.join('\n\n');

                                return { title: chapterTitle, content };
                            } catch {
                                return { title: '', content: '' };
                            }
                        })
                    );

                    const chapters = await Promise.all(chapterPromises);

                    return {
                        title: b.title,
                        bookUrl: b.link,
                        cover_image: b.cover_image,
                        author,
                        genres: b.genres,
                        description,
                        chapters
                    };
                } catch {
                    return null;
                }
            })
        );

        const results = await Promise.all(bookPromises);
        resultJSON.results = results.filter(r => r !== null);

        res.json(resultJSON);

    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.listen(PORT, () => console.log(`✅ Server chạy tại http://localhost:${PORT}`));

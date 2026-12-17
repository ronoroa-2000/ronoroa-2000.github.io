# Vighnesh Deshmukh: Robotics Portfolio

Built by GitHub Pages (Jekyll) straight from this repo. No tools needed.

## Edit the text
All text lives in two files. Open one on github.com, click the pencil icon,
edit, and click "Commit changes". The site updates in about a minute.

- `_data/profile.yml`: home page intro, skills, about me, contact
- `_data/projects.yml`: everything on the project pages, in display order

Text in `[[double brackets]]` is shown highlighted yellow as a reminder to fill it in.
You can use **bold**, *italic* and [links](https://example.com) inside the text.

## Images
Upload images into `assets/img/` and put the file name in `projects.yml`
(`hero:` for the main image, `gallery:` for extra ones).

## Add a project
Copy a project block in `_data/projects.yml` and give it a new `slug`, then copy
`projects/mars-rover.html` to `projects/<slug>.html` and change the `slug:` line.

## Recruiter PDFs
Open a project page in Chrome, press Ctrl+P (Cmd+P on Mac), choose "Save as PDF"
and turn off "Headers and footers".

## Preview on your computer (optional)
`gem install jekyll` then `jekyll serve` in this folder, and open http://localhost:4000

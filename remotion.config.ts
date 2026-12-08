import {Config} from '@remotion/cli/config';

Config.setOverwriteOutput(true);
Config.setPublicDir(process.cwd());
Config.setChromiumOpenGlRenderer('angle');

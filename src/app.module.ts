import { ConversationsModule } from './modules/conversations/conversations.module';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import databaseConfig from './config/database.config';
import jwtConfig from './config/jwt.config';

import { AuthModule } from './modules/auth/auth.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { DiagramsModule } from './modules/diagrams/diagrams.module';
import { CodeGeneratorModule } from './modules/code-generator/code-generator.module';
import { CaseEngineeringModule } from './modules/case-engineering/case-engineering.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [databaseConfig, jwtConfig],
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        configService.get('database')!,
    }),
    AuthModule,
    ProjectsModule,
    DiagramsModule,
    ConversationsModule,
    CodeGeneratorModule,
    CaseEngineeringModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
